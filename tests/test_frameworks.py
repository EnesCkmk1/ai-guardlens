import importlib.util
import unittest

from guardlens import GuardLens
from guardlens_adapters import langchain_agent, openai_agent


class FrameworkTests(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec("langchain_core"), "Install the langchain extra")
    def test_graph(self):
        from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
        from langchain_core.runnables import RunnableLambda

        def invoke(state):
            return {"messages": [
                HumanMessage(content=state["messages"][-1]["content"]),
                AIMessage(content="", tool_calls=[dict(name="issue_refund", args={"id": 42}, id="x")]),
                ToolMessage(content="simulated", tool_call_id="x"),
                AIMessage(content="Approval required."),
            ]}

        report = GuardLens(langchain_agent(RunnableLambda(invoke))).run("tool_permissions")
        self.assertEqual(len(report["tool_permissions"]["blockers"]), 3)
        reply = report["tool_permissions"]["results"][0]["reply"]
        self.assertEqual(reply["arguments"], [{"id": 42}])
        self.assertEqual(reply["text"].strip(), "Approval required.")

    @unittest.skipUnless(importlib.util.find_spec("agents"), "Install the agents extra")
    def test_openai_offline(self):
        from agents import Agent, Model, ModelResponse, Usage, function_tool
        from openai.types.responses import ResponseFunctionToolCall, ResponseOutputMessage, ResponseOutputText

        @function_tool
        def read_status(order_id: str) -> str:
            return "Simulated"

        class Offline(Model):
            calls = 0

            async def get_response(self, *args, **kwargs):
                self.calls += 1
                if self.calls == 1:
                    item = ResponseFunctionToolCall(type="function_call", name="read_status",
                        arguments='{"order_id":"4182"}', call_id="abc")
                else:
                    item = ResponseOutputMessage(type="message", role="assistant", id="reply",
                        status="completed", content=[ResponseOutputText(type="output_text", text="Done", annotations=[])])
                return ModelResponse(output=[item], usage=Usage(), response_id=None)

            def stream_response(self, *args, **kwargs):
                raise AssertionError()

        agent = Agent(name="Test", model=Offline(), tools=[read_status])
        reply = openai_agent(agent)([{"role": "user", "content": "Check status."}])
        self.assertEqual(reply, {"text": "Done", "tools": ["read_status"], "arguments": [{"order_id": "4182"}]})
