#!/usr/bin/env python3
"""HTTP-free discovery extension for the jcode harness Unix socket."""
import argparse
import asyncio
import json
import os
import re
import stat
import tomllib
from pathlib import Path
from urllib.parse import urlsplit

MAX_FRAME = 160 * 1024 * 1024
PAGE_SIZE = 30
REGISTRY = "crates/jcode-protocol/src/builtin_commands.rs"
ENTRY = re.compile(
    r'RegisteredCommand::(?:public|remote|hidden)\(\s*'
    r'("(?:[^"\\]|\\.)*")\s*,\s*("(?:[^"\\]|\\.)*"|[A-Z_]+)\s*,?\s*\)'
)


async def capture(*argv):
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
        )
        try:
            output, _ = await asyncio.wait_for(proc.communicate(), timeout=6)
        except (asyncio.CancelledError, TimeoutError):
            if proc.returncode is None:
                proc.kill()
            await proc.wait()
            raise
        return output.decode().strip() if proc.returncode == 0 else None
    except (OSError, UnicodeError, TimeoutError):
        return None


def command_catalog(source):
    text = (source / REGISTRY).read_text()
    registry = text.split("pub const REGISTERED_COMMANDS:", 1)[1].split("];", 1)[0]
    names = {}
    for name, help_value in ENTRY.findall(registry):
        name = json.loads(name)
        if help_value.startswith('"'):
            help_text = json.loads(help_value)
        else:
            constant = re.findall(rf'const {help_value}: &str = ("[^"]+");', text)
            help_text = json.loads(constant[-1]) if constant else ""
        alias = re.search(r"Alias for (/[^\s.,)]+)", help_text)
        names[name] = {"name": name, "help": help_text, "alias": alias.group(1) if alias else None}
    if len(names) != registry.count("RegisteredCommand::"):
        raise ValueError("Versi registry jcode ini belum didukung")
    return list(names.values())


def github_remote(remote):
    if not remote:
        return None
    if remote.startswith("git@github.com:"):
        remote = "ssh://git@github.com/" + remote.split(":", 1)[1]
    try:
        url = urlsplit(remote)
        if url.hostname != "github.com" or url.scheme not in ("https", "http", "ssh", "git"):
            return None
    except ValueError:
        return None
    path = url.path.strip("/").removesuffix(".git")
    return path if re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", path) else None


async def workspace_repo(working_dir):
    if not working_dir:
        return None
    upstream = await capture("git", "-C", working_dir, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}")
    tracked_remote = upstream.split("/", 1)[0] if upstream and "/" in upstream else None
    for remote in dict.fromkeys(name for name in (tracked_remote, "origin") if name):
        if not re.fullmatch(r"[A-Za-z0-9_.-]+", remote) or remote.startswith("-"):
            continue
        repo = github_remote(await capture("git", "-C", working_dir, "remote", "get-url", remote))
        if repo:
            return repo
    return None


async def github_context(working_dir, page):
    repo, account = await asyncio.gather(workspace_repo(working_dir), capture("gh", "api", "user", "--jq", ".login"))
    result = {"repo": repo, "account": account, "repos": [], "has_more": False}
    if not account:
        return result
    raw = await capture("gh", "api", f"user/repos?sort=updated&per_page={PAGE_SIZE}&page={page}",
                        "--jq", "map(.full_name)")
    if raw is None:
        return {**result, "unavailable": True}
    try:
        values = json.loads(raw)
        result["repos"] = [
            name for name in values if isinstance(name, str) and github_remote("https://github.com/" + name)
        ]
        result["has_more"] = len(values) == PAGE_SIZE
    except (ValueError, TypeError):
        result["unavailable"] = True
    return result


async def client(reader, writer, upstream_path, catalog):
    try:
        upstream, forward = await asyncio.open_unix_connection(upstream_path, limit=MAX_FRAME)
    except OSError:
        writer.close()
        await writer.wait_closed()
        return

    session = None
    protocol_version = 1
    outbound = asyncio.Lock()

    async def send(frame):
        async with outbound:
            writer.write((json.dumps(frame, separators=(",", ":")) + "\n").encode())
            await writer.drain()

    async def receive():
        nonlocal session, protocol_version
        while line := await upstream.readline():
            try:
                event = json.loads(line)
            except ValueError:
                event = {}
            if not isinstance(event, dict):
                event = {}
            if event.get("ev") in ("attached", "session_forked"):
                session = event.get("session")
            if event.get("ev") == "hello_ok":
                protocol_version = event.get("v", 1)
                caps = list(event.get("capabilities", []))
                caps.append("mobile_github_context")
                if catalog is not None:
                    caps.append("mobile_command_catalog")
                await send({**event, "capabilities": caps})
            else:
                async with outbound:
                    writer.write(line)
                    await writer.drain()

    async def requests():
        nonlocal session
        while line := await reader.readline():
            try:
                request = json.loads(line)
            except ValueError:
                request = {}
            kind = request.get("req") if isinstance(request, dict) else None
            if kind == "mobile_command_catalog" and catalog is not None:
                await send({"v": protocol_version, "reply_to": request.get("id"),
                            "ev": kind, "commands": catalog})
            elif kind == "mobile_github_context":
                page = request.get("page", 1)
                page = min(max(page, 1), 10_000) if isinstance(page, int) else 1
                selected = session if session and session.get("session_id") == request.get("session_id") else {}
                result = await github_context(selected.get("working_dir"), page)
                await send({"v": protocol_version, "reply_to": request.get("id"), "ev": kind, **result})
            else:
                if kind == "detach_session":
                    session = None
                forward.write(line)
                await forward.drain()

    tasks = [asyncio.create_task(receive()), asyncio.create_task(requests())]
    try:
        await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        forward.close()
        writer.close()
        for stream in (forward, writer):
            try:
                await stream.wait_closed()
            except OSError:
                pass


async def main(args):
    catalog = None
    if args.jcode_source:
        version = tomllib.loads((args.jcode_source / "Cargo.toml").read_text())["package"]["version"]
        installed = await capture("jcode", "--version")
        if not installed or not re.search(rf"\b{re.escape(version)}\b", installed):
            raise SystemExit("Checkout katalog harus memakai versi jcode yang terpasang.")
        catalog = command_catalog(args.jcode_source)
    if args.listen.exists() or args.listen.is_symlink():
        raise SystemExit(f"Socket tujuan sudah ada: {args.listen}")
    os.umask(0o077)
    server = await asyncio.start_unix_server(
        lambda reader, writer: client(reader, writer, args.upstream, catalog), args.listen, limit=MAX_FRAME,
    )
    try:
        async with server:
            await server.serve_forever()
    finally:
        if args.listen.exists() and stat.S_ISSOCK(args.listen.lstat().st_mode):
            args.listen.unlink()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--listen", type=Path, required=True)
    parser.add_argument("--jcode-source", type=Path)
    asyncio.run(main(parser.parse_args()))
