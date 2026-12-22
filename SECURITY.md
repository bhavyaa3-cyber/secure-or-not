# Security notes

This project is a classroom teaching simulation, not a production application or a secure messaging service.

- Do not use real passwords, personal information, or real messages in the activities.
- The HTTP exercise intentionally places the fictional password in a temporary in-memory observer event to demonstrate exposure. HTTPS-mode events contain encrypted payloads instead.
- Room state is held in one Node.js process's memory. There is no database; reset or server restart clears the room.
- The app is designed for a controlled classroom network. Do not expose it directly to the public internet or use it for real accounts or confidential communications.
- Plain HTTP on a LAN does not protect the page or API traffic. Use an HTTPS deployment with a trusted certificate for the full browser-cryptography demonstration.
- The LAN compatibility encryption fallback is intentionally labeled as a classroom demonstration and is not cryptographically secure.

For a suspected issue in the project itself, open a GitHub issue with a minimal reproduction. Never include real credentials or personal information in an issue.
