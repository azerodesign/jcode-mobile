# Pairing over WireGuard

WireGuard is the recommended private transport for a self-hosted Jcode relay.
The VPN encrypts the connection between the phone and the computer running
Jcode. The relay token remains an additional application-level gate.

## Topology

```text
Android phone  10.8.0.2  ── WireGuard ──  10.8.0.1  Jcode host
                                                    ├─ jcode-api.sock
                                                    └─ jcode-relay :7331
```

Use a dedicated VPN subnet. The examples below use `10.8.0.0/24`.

## 1. Install WireGuard

On Debian or Ubuntu:

```bash
sudo apt update
sudo apt install wireguard
```

Install the official **WireGuard** app on Android. Generate the phone key in
the app. Keep private keys private and do not commit either configuration.

## 2. Configure the Jcode host

Generate a host key:

```bash
umask 077
wg genkey | tee host.key | wg pubkey > host.pub
cat host.pub
```

Create `/etc/wireguard/wg0.conf` and replace the placeholders:

```ini
[Interface]
Address = 10.8.0.1/24
ListenPort = 51820
PrivateKey = <HOST_PRIVATE_KEY>

[Peer]
PublicKey = <PHONE_PUBLIC_KEY>
AllowedIPs = 10.8.0.2/32
```

Start it:

```bash
sudo systemctl enable --now wg-quick@wg0
sudo wg show
```

Allow UDP `51820` in the VPS or router firewall. Do not expose relay TCP
port `7331` publicly.

## 3. Configure Android

Create a tunnel in the WireGuard app:

```ini
[Interface]
Address = 10.8.0.2/24
PrivateKey = <PHONE_PRIVATE_KEY>

[Peer]
PublicKey = <HOST_PUBLIC_KEY>
Endpoint = <PUBLIC_HOSTNAME_OR_IP>:51820
AllowedIPs = 10.8.0.0/24
PersistentKeepalive = 25
```

Activate the tunnel and verify that the host can see the peer:

```bash
sudo wg show
```

## 4. Run Jcode and the relay

Start the Jcode API bridge as usual, then bind the relay to the WireGuard
address only:

```bash
cd jcode-mobile/rust
cargo build --release --bin jcode-relay

export JCODE_RELAY_TOKEN="$(openssl rand -hex 32)"
./target/release/jcode-relay \
  10.8.0.1:7331 \
  "$XDG_RUNTIME_DIR/jcode-api.sock"
```

The relay must be able to reach `jcode-api.sock`. Keep the token in a password
manager or another secure channel. Anyone holding it can operate the agent.

## 5. Pair the app

In **Jcode Mobile → Pairing** enter:

```text
Host: 10.8.0.1
Port: 7331
Token: <JCODE_RELAY_TOKEN>
```

Tap **Simpan & Hubungkan**. A successful connection should show `relay_ok`,
then `hello_ok`, followed by the session list.

## Troubleshooting

- `connection refused`: check `sudo wg show` and confirm the relay listens on
  `10.8.0.1:7331`.
- `relay_denied`: regenerate or re-enter the exact relay token.
- `relay: cannot connect to jcode API`: start `jcode api-bridge` and verify
  `$XDG_RUNTIME_DIR/jcode-api.sock`.
- No handshake: allow UDP `51820` and check that the phone's `Endpoint` is
  reachable from its current network.

Never bind the relay to `0.0.0.0` unless a separate firewall explicitly
restricts it to the WireGuard interface.
