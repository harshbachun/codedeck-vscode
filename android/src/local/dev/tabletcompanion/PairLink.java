package local.dev.tabletcompanion;

import java.util.ArrayList;
import java.util.List;

/**
 * The link inside a pairing QR code: http://HOST:PORT/#pair=CODE&hosts=HOST2:PORT2,HOST3:PORT3
 * Only loopback and private-network addresses are accepted, and the code may only hold letters,
 * digits and hyphens, so a QR code from anywhere else is refused.
 */
final class PairLink {
    final List<String> addresses = new ArrayList<>(); // "host:port", in the order to try
    final String code;

    private PairLink(String code) { this.code = code; }

    /** Returns null if the text is not a valid pairing link. */
    static PairLink parse(String text) {
        if (text == null) return null;
        String s = text.trim();
        if (s.length() > 600 || !s.startsWith("http://")) return null;
        int hash = s.indexOf('#');
        if (hash < 0) return null;
        String authority = s.substring("http://".length(), hash);
        int slash = authority.indexOf('/');
        if (slash >= 0) authority = authority.substring(0, slash);
        String code = null;
        String hosts = null;
        for (String part : s.substring(hash + 1).split("&")) {
            if (part.startsWith("pair=")) code = part.substring(5);
            else if (part.startsWith("hosts=")) hosts = part.substring(6);
        }
        if (code == null || code.isEmpty() || code.length() > 32 || !code.matches("[A-Za-z0-9-]+")) return null;
        PairLink link = new PairLink(code);
        link.add(authority);
        if (hosts != null) for (String h : hosts.split(",")) link.add(h);
        return link.addresses.isEmpty() ? null : link;
    }

    private void add(String hostPort) {
        String a = hostPort.trim().toLowerCase();
        if (Address.check(a) == null && !addresses.contains(a) && addresses.size() < 6) addresses.add(a);
    }
}
