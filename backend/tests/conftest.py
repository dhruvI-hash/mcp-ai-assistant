import json
import os
import tempfile

# Tests use throwaway demo data and never touch real integrations.
os.environ["DATA_DIR"] = tempfile.mkdtemp()
for key in ("DATABASE_URL", "SLACK_BOT_TOKEN", "GOOGLE_SERVICE_ACCOUNT_FILE", "GOOGLE_SHEET_ID"):
    os.environ[key] = ""


class FakeLLM:
    """Plays back a script: each step is either a list of (tool, arguments) or a final answer."""

    def __init__(self, *steps):
        self.steps = list(steps)
        self.inputs = []

    async def stream(self, instructions, items, tools):
        self.inputs.append(list(items))
        step = self.steps.pop(0)
        if isinstance(step, str):
            yield "text", step
            yield "output", [{"type": "message", "role": "assistant",
                              "content": [{"type": "output_text", "text": step}]}]
        else:
            yield "output", [
                {"type": "function_call", "call_id": f"c{len(self.inputs)}_{i}", "name": name,
                 "arguments": json.dumps(args)}
                for i, (name, args) in enumerate(step)
            ]
