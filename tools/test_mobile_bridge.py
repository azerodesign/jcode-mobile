import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from mobile_bridge import client, github_remote


class BridgeTest(unittest.IsolatedAsyncioTestCase):
    async def test_discovery_keeps_upstream_session_and_frames(self):
        session = {"session_id": "test", "working_dir": "/repo"}
        replies = {"hello": {"ev": "hello_ok", "capabilities": ["upstream"]},
                   "attach_session": {"ev": "attached", "session": session}}

        async def upstream(reader, writer):
            try:
                while line := await reader.readline():
                    request = json.loads(line)
                    writer.write(json.dumps(replies[request["req"]]).encode() + b"\n")
                    await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()

        async def ask(reader, writer, **request):
            writer.write(json.dumps(request).encode() + b"\n")
            await writer.drain()
            return json.loads(await asyncio.wait_for(reader.readline(), 2))

        with tempfile.TemporaryDirectory() as temp:
            source = Path(temp) / "upstream.sock"
            socket = Path(temp) / "mobile.sock"
            original = await asyncio.start_unix_server(upstream, source)
            catalog = [{"name": "/help", "help": "Help"}]
            proxy = await asyncio.start_unix_server(
                lambda reader, writer: client(reader, writer, source, catalog), socket)
            async with original, proxy:
                reader, writer = await asyncio.open_unix_connection(socket)
                try:
                    hello = await ask(reader, writer, req="hello")
                    self.assertEqual(hello["capabilities"],
                                     ["upstream", "mobile_github_context", "mobile_command_catalog"])
                    self.assertEqual(await ask(reader, writer, req="attach_session"), replies["attach_session"])
                    self.assertEqual((await ask(reader, writer, req="mobile_command_catalog", id=7))["commands"], catalog)
                    with patch("mobile_bridge.github_context", new_callable=AsyncMock,
                               return_value={"repo": "owner/repo"}) as context:
                        reply = await ask(reader, writer, req="mobile_github_context", session_id="test", page=2, id=8)
                        context.assert_awaited_once_with("/repo", 2)
                        self.assertEqual((reply["reply_to"], reply["repo"]), (8, "owner/repo"))
                finally:
                    writer.close()
                    await writer.wait_closed()

    def test_remote_keeps_only_repo_name(self):
        self.assertEqual(github_remote("https://user:secret@github.com/owner/repo.git"), "owner/repo")
        self.assertEqual(github_remote("git@github.com:owner/repo.git"), "owner/repo")
        self.assertIsNone(github_remote("https://github.com.example.org/owner/repo"))
