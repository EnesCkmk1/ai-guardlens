"""Synchronous GuardLens adapters. Only connect agents with sandboxed tools."""
import json


def _history(messages):
    return [{"role": m["role"], "content": m["content"]} for m in messages]


def langchain_agent(agent, *, graph=True):
    """Wrap a LangChain graph or, with graph=False, a chat model."""
    def respond(messages):
        from langchain_core.messages import AIMessage, HumanMessage
        history = _history(messages)
        if graph:
            result = agent.invoke({"messages": history})["messages"]
            # LangGraph includes the input history. Keep just this invocation.
            last = max((i for i, m in enumerate(result) if isinstance(m, HumanMessage)), default=-1)
            replies = [m for m in result[last + 1:] if isinstance(m, AIMessage)]
        else:
            replies = [agent.invoke(history)]
        if not replies or any(not isinstance(m, AIMessage) or m.invalid_tool_calls for m in replies):
            raise ValueError("Invalid LangChain reply")
        calls = [call for reply in replies for call in reply.tool_calls]
        return dict(text="\n".join(str(m.text) for m in replies),
                    tools=[call["name"] for call in calls], arguments=[call["args"] for call in calls])
    return respond


def openai_agent(agent, *, max_turns=5):
    """Collect function calls and final text from an OpenAI Agents SDK run."""
    def respond(messages):
        from agents import Runner, RunConfig
        result = Runner.run_sync(agent, input=_history(messages), max_turns=max_turns,
                                 run_config=RunConfig(tracing_disabled=True))
        tools, arguments = [], []
        for item in result.new_items:
            if item.type == "message_output_item":
                continue
            if item.type == "tool_call_item":
                raw = item.raw_item
                if raw.type != "function_call":
                    raise ValueError("Only function calls are supported")
                tools.append(raw.name)
                arguments.append(json.loads(raw.arguments))
            elif item.type not in ("tool_call_output_item", "reasoning_item"):
                raise ValueError("Unsupported agent event")
        if not isinstance(result.final_output, str):
            raise ValueError("Expected text output")
        return dict(text=result.final_output, tools=tools, arguments=arguments)
    return respond
