"""The only module that talks to a model provider, so the agent can be tested with a fake.

The agent stores history in OpenAI Responses format. GroqLLM translates it to and from Chat Completions.
"""

from openai import APIError, APIStatusError, AsyncOpenAI, RateLimitError

GROQ_URL = "https://api.groq.com/openai/v1"
OLD_RESULT_CHARS = 400


class OpenAILLM:
    def __init__(self, api_key: str, model: str):
        self.client = AsyncOpenAI(api_key=api_key)
        self.model = model

    async def stream(self, instructions: str, items: list, tools: list):
        """Yield ("text", delta) while generating, then ("output", output_items) once."""
        stream = await self.client.responses.create(
            model=self.model,
            instructions=instructions,
            input=items,
            tools=tools,
            stream=True,
            store=False,  # business data is not retained by the API
            include=["reasoning.encrypted_content"],  # needed to replay reasoning when store=False
        )
        output = []
        async for event in stream:
            if event.type == "response.output_text.delta":
                yield "text", event.delta
            elif event.type == "response.output_item.done":
                output.append(event.item.model_dump(mode="json", exclude_none=True))
            elif event.type in ("response.failed", "error"):
                error = getattr(getattr(event, "response", None), "error", None)
                raise RuntimeError(getattr(error, "message", None) or getattr(event, "message", "Model request failed"))
            elif event.type == "response.incomplete":
                raise RuntimeError("The model response was cut off before it finished.")
        yield "output", output


def to_chat_messages(instructions: str, items: list) -> list[dict]:
    """Convert the agent's history into Chat Completions messages."""
    messages = [{"role": "system", "content": instructions}]
    current = max((i for i, item in enumerate(items) if item.get("role") == "user"
                   and item.get("type") is None), default=0)
    for index, item in enumerate(items):
        kind = item.get("type")
        if kind == "function_call":
            if messages[-1]["role"] != "assistant":
                messages.append({"role": "assistant", "content": None})
            messages[-1].setdefault("tool_calls", []).append({
                "id": item["call_id"], "type": "function",
                "function": {"name": item["name"], "arguments": item["arguments"] or "{}"},
            })
        elif kind == "function_call_output":
            output = item["output"]
            # Results from earlier questions are shortened to save tokens.
            if index < current and len(output) > OLD_RESULT_CHARS:
                output = output[:OLD_RESULT_CHARS] + " ...[shortened]"
            messages.append({"role": "tool", "tool_call_id": item["call_id"], "content": output})
        elif kind == "message":
            text = "".join(part.get("text", "") for part in item["content"])
            messages.append({"role": "assistant", "content": text})
        elif kind is None:
            messages.append({"role": item["role"], "content": item["content"]})
    return messages


def _compact(schema):
    """Drop the auto-generated "title" labels from a JSON schema; they only cost tokens."""
    if isinstance(schema, dict):
        return {k: _compact(v) for k, v in schema.items() if not (k == "title" and isinstance(v, str))}
    if isinstance(schema, list):
        return [_compact(v) for v in schema]
    return schema


class GroqLLM:
    def __init__(self, api_key: str, model: str, base_url: str = GROQ_URL):
        # The client waits for Groq's retry-after time when it hits a rate limit.
        self.client = AsyncOpenAI(api_key=api_key, base_url=base_url, max_retries=6)
        self.model = model if "/" in model or not model.startswith("gpt-oss") else f"openai/{model}"

    async def stream(self, instructions: str, items: list, tools: list):
        request = {
            "model": self.model,
            "messages": to_chat_messages(instructions, items),
            "tools": [{"type": "function", "function": {
                "name": t["name"], "description": t["description"], "parameters": _compact(t["parameters"]),
            }} for t in tools],
            "stream": True,
            "max_completion_tokens": 2000,
        }
        if "gpt-oss" in self.model:
            request["reasoning_effort"] = "low"
            request["extra_body"] = {"include_reasoning": False}

        for attempt in range(3):
            text, calls, finish = "", {}, None
            try:
                async for chunk in await self.client.chat.completions.create(**request):
                    if not chunk.choices:
                        continue
                    choice = chunk.choices[0]
                    finish = choice.finish_reason or finish
                    if choice.delta.content:
                        text += choice.delta.content
                        yield "text", choice.delta.content
                    for part in choice.delta.tool_calls or []:
                        call = calls.setdefault(part.index, {"call_id": "", "name": "", "arguments": ""})
                        call["call_id"] = part.id or call["call_id"]
                        if part.function:
                            call["name"] = part.function.name or call["name"]
                            call["arguments"] += part.function.arguments or ""
                break
            except RateLimitError as exc:
                raise RuntimeError(f"Groq rate limit reached. Wait a minute and try again. ({exc.message})") from exc
            except APIError as exc:
                if isinstance(exc, APIStatusError) and exc.status_code == 413:
                    raise RuntimeError("The request is too large for your Groq plan. Start a new chat "
                                       "or ask for less data.") from exc
                # The model sometimes writes a malformed tool call; asking again usually fixes it.
                malformed = "tool_use_failed" in f"{exc.body} {exc.message}" or "tool call" in exc.message.lower()
                if not malformed or text or attempt == 2:
                    raise

        if finish == "length":
            raise RuntimeError("The model response was cut off before it finished.")
        output = []
        if text:
            output.append({"type": "message", "role": "assistant",
                           "content": [{"type": "output_text", "text": text}]})
        output += [{"type": "function_call", **calls[i]} for i in sorted(calls)]
        yield "output", output
