import json
import unittest

import httpx2

from lusor import Lusor


class SkillLanguageTest(unittest.TestCase):
    def setUp(self) -> None:
        self.requests: list[httpx2.Request] = []
        http = self.enterContext(
            httpx2.Client(
                base_url="https://example.invalid",
                transport=httpx2.MockTransport(self.respond),
            )
        )
        self.client = Lusor(api_key="test")
        self.client._rest.set_httpx_client(http)

    def respond(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        if request.method == "POST":
            return httpx2.Response(202, json={"id": "task-1"})
        result = {
            "success": True,
            "status": "completed",
            "recordingUrl": "https://example.invalid/recording",
            "error": None,
        }
        if request.url.path == "/v1/agent/task-1":
            return httpx2.Response(200, json={**result, "expiresAt": None})
        self.assertEqual(request.url.path, "/v1/interact/task-1")
        return httpx2.Response(200, json={**result, "output": "done"})

    def test_agent_sends_language_only_on_start(self) -> None:
        self.client.agent("Read the title", skill_language="ko")
        start, poll = self.requests
        self.assertEqual(start.url.path, "/v1/agent")
        self.assertEqual(
            json.loads(start.content),
            {"prompt": "Read the title", "skillLanguage": "ko"},
        )
        self.assertEqual(poll.method, "GET")
        self.assertEqual(poll.url.path, "/v1/agent/task-1")
        self.assertFalse(poll.url.query)

    def test_interact_can_override_language_on_a_later_turn(self) -> None:
        task, _ = self.client.interact(
            "app://settings", prompt="Read the title", skill_language="ko"
        )
        self.client.interact(task, prompt="List the rows", skill_language="en")
        start, _, turn, _ = self.requests
        self.assertEqual(start.url.path, "/v1/interact")
        self.assertEqual(json.loads(start.content)["skillLanguage"], "ko")
        self.assertEqual(turn.url.path, "/v1/interact/task-1")
        self.assertEqual(
            json.loads(turn.content), {"prompt": "List the rows", "skillLanguage": "en"}
        )

    def test_omitted_language_preserves_defaults_and_inheritance(self) -> None:
        self.client.start_agent("Read the title")
        self.client.start_interact("app://settings", prompt="Read the title")
        self.client.start_interact("task-1", prompt="List the rows")
        for request in self.requests:
            self.assertNotIn("skillLanguage", json.loads(request.content))

    def test_start_agent_does_not_set_a_client_default(self) -> None:
        self.client.start_agent("First", skill_language="ko", read="tree")
        self.client.start_agent("Second")
        first, second = self.requests
        self.assertEqual(
            json.loads(first.content),
            {"prompt": "First", "skillLanguage": "ko", "read": "tree"},
        )
        self.assertEqual(json.loads(second.content), {"prompt": "Second"})

    def test_none_leaves_a_continuation_unchanged(self) -> None:
        self.client.start_interact(
            "task-1", prompt="Read the title", skill_language=None
        )
        self.assertEqual(
            json.loads(self.requests[0].content), {"prompt": "Read the title"}
        )


if __name__ == "__main__":
    unittest.main()
