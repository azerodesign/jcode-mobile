# Pairing over Tailscale

Tailscale is the easiest private-network option for using Jcode Mobile from a
phone. It uses WireGuard underneath, but handles device keys, NAT traversal,
and network changes for you.

## 1. Install and sign in

Install Tailscale on the computer or VPS that runs Jcode, then sign in to the
same tailnet on Android:

```bash
sudo apt update
sudo apt install tailscale
sudo systemctl enable --now tailscaled
sudo tailscale up
```

Complete the login URL in a browser. Install the official Tailscale Android
app, sign in with the same account, and enable the VPN tunnel.

Check the host address:

```bash
tailscale ip -4
tailscale status
```

The host should have a `100.x.y.z` address. The phone and host must appear in
the same tailnet. MagicDNS can also be used instead of the numeric address.

## 2. Start Jcode and the relay

Start the Jcode API bridge, then bind the relay to the host's Tailscale IP.
Do not bind it to `0.0.0.0`:

```bash
cd jcode-mobile/rust
cargo build --release --bin jcode-relay

export JCODE_RELAY_TOKEN="$(openssl rand -hex 32)"
./target/release/jcode-relay \
  "$(tailscale ip -4):7331" \
  "$XDG_RUNTIME_DIR/jcode-api.sock"
```

Keep the token private. It grants access to the Jcode agent after the
Tailscale network connection is established.

## 3. Pair Android

In **Jcode Mobile → Pairing**, enter:

```text
Host: <Tailscale IPv4 of the Jcode host, for example 100.80.12.34>
Port: 7331
Token: <JCODE_RELAY_TOKEN>
```

Tap **Simpan & Hubungkan**. The expected sequence is `relay_ok`, `hello_ok`,
and then the session list.

## 4. Restrict the relay further (recommended)

The relay already defaults to localhost. When using Tailscale, explicitly bind
it to the `100.x.y.z` address as above. You can additionally restrict access
with a host firewall or a Tailscale ACL that permits only the phone device.

Do not expose TCP port `7331` on the public interface or router port-forward it.

## Troubleshooting

- `tailscale ip -4` returns nothing: finish `tailscale up` login first.
- Phone cannot connect: verify both devices are online in `tailscale status`.
- `connection refused`: verify the relay is bound to the Tailscale IP and port.
- `relay_denied`: re-enter the exact token generated for the running relay.
- API socket error: start `jcode api-bridge` and check
  `$XDG_RUNTIME_DIR/jcode-api.sock`.
