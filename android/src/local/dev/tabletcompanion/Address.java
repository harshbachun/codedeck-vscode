package local.dev.tabletcompanion;

/** "host:port" checks shared by the typed address and scanned QR codes: loopback or private IPv4 only. */
final class Address {
    private Address() {}

    /** Returns null when valid; otherwise a message for the user. */
    static String check(String input) {
        String s = input.trim();
        int colon = s.lastIndexOf(':');
        if (colon <= 0 || colon == s.length() - 1) {
            return "Enter the address as host:port, e.g. 127.0.0.1:47615.";
        }
        String host = s.substring(0, colon);
        String portText = s.substring(colon + 1);
        if (portText.length() > 5 || portText.charAt(0) == '0' || !isAsciiDigits(portText)) {
            return "The port must be a number from 1 to 65535.";
        }
        int port = Integer.parseInt(portText);
        if (port < 1 || port > 65535) {
            return "The port must be a number from 1 to 65535.";
        }
        if (!host.equals("127.0.0.1") && !host.equalsIgnoreCase("localhost") && !isPrivateIpv4(host)) {
            return "The host must be 127.0.0.1, localhost or a private address (10.x.x.x, 172.16-31.x.x, 192.168.x.x).";
        }
        return null;
    }

    static String host(String valid) { return valid.trim().substring(0, valid.trim().lastIndexOf(':')).toLowerCase(); }

    static int port(String valid) { String s = valid.trim(); return Integer.parseInt(s.substring(s.lastIndexOf(':') + 1)); }

    static boolean isAsciiDigits(String s) {
        if (s.isEmpty()) return false;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch < '0' || ch > '9') return false;
        }
        return true;
    }

    static boolean isPrivateIpv4(String host) {
        String[] parts = host.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] o = new int[4];
        for (int i = 0; i < 4; i++) {
            String p = parts[i];
            if (p.isEmpty() || p.length() > 3 || !isAsciiDigits(p)) return false;
            if (p.length() > 1 && p.charAt(0) == '0') return false; // WebView would read 010 as octal
            o[i] = Integer.parseInt(p);
            if (o[i] > 255) return false;
        }
        if (o[0] == 10) return true;
        if (o[0] == 172 && o[1] >= 16 && o[1] <= 31) return true;
        return o[0] == 192 && o[1] == 168;
    }
}
