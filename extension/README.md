# Tablet Companion

Touch dashboard for structured Python editing from a tablet on your own network. The extension runs a small local server inside VS Code; a tablet browser connects to it, shows the editor context, and inserts code into your active Python editor.

## Use

1. Run **Tablet Companion: Start** from the Command Palette.
2. Run **Tablet Companion: Show Pairing Code**, open the shown address on the tablet and enter the code.
3. **Tablet Companion: Revoke All Devices** removes all paired tablets. **Stop** shuts the server down.

## Security

The server speaks plain HTTP/WebSocket (no TLS). Use it only on a network you trust. Set `tabletCompanion.allowLan` to `false` to accept connections from this computer only. The server does not start automatically unless `tabletCompanion.autoStart` is enabled, and stops after `tabletCompanion.idleStopMinutes` without a connected tablet.

Running Python is disabled in untrusted workspaces.
