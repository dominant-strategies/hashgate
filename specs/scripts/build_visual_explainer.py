#!/usr/bin/env python3
"""
Generates the plain-language visual explainer for Counterflare:
  1. 4 custom vector SVG network/flow diagrams using shaded 3D cylinder nodes
  2. Self-contained HTML document (for Chromium vector PDF export + 2.5x PNG figure screenshots)
"""

from pathlib import Path
import html

OUT_DIR = Path(__file__).resolve().parent.parent
FIG_DIR = OUT_DIR / "figures"
FIG_DIR.mkdir(parents=True, exist_ok=True)


PALETTES = {
    "blue": {
        "body_l": "#3B82F6",
        "body_m": "#2563EB",
        "body_r": "#1D4ED8",
        "top": "#60A5FA",
        "stroke": "#1E3A8A",
        "pill_bg": "#EFF6FF",
        "pill_fg": "#1D4ED8",
    },
    "emerald": {
        "body_l": "#10B981",
        "body_m": "#059669",
        "body_r": "#047857",
        "top": "#34D399",
        "stroke": "#064E3B",
        "pill_bg": "#ECFDF5",
        "pill_fg": "#047857",
    },
    "violet": {
        "body_l": "#8B5CF6",
        "body_m": "#7C3AED",
        "body_r": "#6D28D9",
        "top": "#A78BFA",
        "stroke": "#4C1D95",
        "pill_bg": "#F5F3FF",
        "pill_fg": "#6D28D9",
    },
    "amber": {
        "body_l": "#F59E0B",
        "body_m": "#D97706",
        "body_r": "#B45309",
        "top": "#FBBF24",
        "stroke": "#78350F",
        "pill_bg": "#FFFBEB",
        "pill_fg": "#B45309",
    },
    "slate": {
        "body_l": "#475569",
        "body_m": "#334155",
        "body_r": "#1E293B",
        "top": "#64748B",
        "stroke": "#0F172A",
        "pill_bg": "#F1F5F9",
        "pill_fg": "#334155",
    },
    "rose": {
        "body_l": "#F43F5E",
        "body_m": "#E11D48",
        "body_r": "#BE123C",
        "top": "#FB7185",
        "stroke": "#881337",
        "pill_bg": "#FFF1F2",
        "pill_fg": "#BE123C",
    },
}


def svg_defs() -> str:
    grads = []
    for name, p in PALETTES.items():
        grads.append(f"""
        <linearGradient id="cyl-{name}" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="{p['body_l']}" />
          <stop offset="45%" stop-color="{p['body_m']}" />
          <stop offset="100%" stop-color="{p['body_r']}" />
        </linearGradient>
        """)
    return f"""
    <defs>
      {''.join(grads)}
      <filter id="soft-shadow" x="-15%" y="-15%" width="130%" height="135%">
        <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#0F172A" flood-opacity="0.12" />
      </filter>
      <marker id="arrow-slate" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#475569" />
      </marker>
      <marker id="arrow-blue" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#2563EB" />
      </marker>
      <marker id="arrow-emerald" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#059669" />
      </marker>
      <marker id="arrow-amber" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#D97706" />
      </marker>
      <marker id="arrow-violet" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#7C3AED" />
      </marker>
      <marker id="arrow-rose" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#E11D48" />
      </marker>
    </defs>
    """


def cylinder_node(
    cx: float,
    top_y: float,
    rx: float,
    body_h: float,
    color: str,
    title: str,
    lines: list[str],
    ry: float = 13.0,
    rings: int = 2,
    badge: str = "",
) -> str:
    """Draws a crisp 3D cylinder node with optional horizontal stack rings and clean labels."""
    p = PALETTES[color]
    x_left = cx - rx
    x_right = cx + rx
    bot_y = top_y + body_h

    ring_paths = []
    if rings > 1:
        for i in range(1, rings):
            ry_pos = top_y + (body_h * i / rings)
            ring_paths.append(
                f'<path d="M {x_left} {ry_pos:.1f} A {rx} {ry} 0 0 0 {x_right} {ry_pos:.1f}" '
                f'fill="none" stroke="rgba(255,255,255,0.32)" stroke-width="1.3" />'
            )
            ring_paths.append(
                f'<circle cx="{x_right - 14:.1f}" cy="{ry_pos - 4:.1f}" r="2.3" fill="rgba(255,255,255,0.8)" />'
            )

    # Text inside or directly below cylinder
    text_items = []
    title_y = top_y + 29
    text_items.append(
        f'<text x="{cx}" y="{title_y}" text-anchor="middle" fill="#FFFFFF" '
        f'font-size="12.5" font-weight="700">{html.escape(title)}</text>'
    )
    for idx, line in enumerate(lines):
        ly = title_y + 16 + idx * 14
        text_items.append(
            f'<text x="{cx}" y="{ly}" text-anchor="middle" fill="rgba(255,255,255,0.92)" '
            f'font-size="10.5" font-weight="500">{html.escape(line)}</text>'
        )

    badge_svg = ""
    if badge:
        bw = max(56, len(badge) * 6.5 + 16)
        bx = cx - bw / 2
        by = top_y - ry - 13
        badge_svg = f"""
        <rect x="{bx:.1f}" y="{by:.1f}" width="{bw:.1f}" height="18" rx="9"
              fill="{p['pill_bg']}" stroke="{p['body_m']}" stroke-width="1.2" />
        <text x="{cx}" y="{by + 12.5:.1f}" text-anchor="middle" fill="{p['pill_fg']}"
              font-size="9.8" font-weight="700">{html.escape(badge)}</text>
        """

    return f"""
    <g filter="url(#soft-shadow)">
      <!-- Ground shadow ellipse -->
      <ellipse cx="{cx}" cy="{bot_y + 4}" rx="{rx * 0.92}" ry="{ry * 0.85}" fill="rgba(15,23,42,0.10)" />
      <!-- Cylinder body -->
      <path d="M {x_left} {top_y}
               L {x_left} {bot_y}
               A {rx} {ry} 0 0 0 {x_right} {bot_y}
               L {x_right} {top_y}
               Z"
            fill="url(#cyl-{color})" stroke="{p['stroke']}" stroke-width="1.5" />
      <!-- Top cap ellipse -->
      <ellipse cx="{cx}" cy="{top_y}" rx="{rx}" ry="{ry}"
               fill="{p['top']}" stroke="{p['stroke']}" stroke-width="1.5" />
      <!-- Inner top highlight -->
      <ellipse cx="{cx}" cy="{top_y}" rx="{rx - 5}" ry="{max(3.0, ry - 3.5)}"
               fill="none" stroke="rgba(255,255,255,0.38)" stroke-width="1" />
      {''.join(ring_paths)}
      {''.join(text_items)}
    </g>
    {badge_svg}
    """


def card_node(x: float, y: float, w: float, h: float, color: str, title: str, lines: list[str], tag: str = "") -> str:
    p = PALETTES[color]
    cx = x + w / 2
    tag_svg = ""
    if tag:
        tag_svg = (
            f'<rect x="{x + 10}" y="{y + 9}" width="{w - 20}" height="17" rx="8.5" fill="{p["pill_bg"]}" />'
            f'<text x="{cx}" y="{y + 21}" text-anchor="middle" fill="{p["pill_fg"]}" font-size="9.5" font-weight="700">{html.escape(tag)}</text>'
        )
    ty = y + (41 if tag else 24)
    t_lines = [
        f'<text x="{cx}" y="{ty}" text-anchor="middle" fill="#0F172A" font-size="12.5" font-weight="700">{html.escape(title)}</text>'
    ]
    for i, ln in enumerate(lines):
        t_lines.append(
            f'<text x="{cx}" y="{ty + 16 + i * 14}" text-anchor="middle" fill="#475569" font-size="10.5">{html.escape(ln)}</text>'
        )
    return f"""
    <g filter="url(#soft-shadow)">
      <rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="#FFFFFF" stroke="{p['body_m']}" stroke-width="1.8" />
      {tag_svg}
      {''.join(t_lines)}
    </g>
    """


def flow_label(x: float, y: float, text: str, color: str = "slate") -> str:
    p = PALETTES[color]
    w = len(text) * 5.9 + 16
    return f"""
    <rect x="{x - w/2:.1f}" y="{y - 10:.1f}" width="{w:.1f}" height="19" rx="9.5"
          fill="#FFFFFF" stroke="{p['body_m']}" stroke-width="1.1" />
    <text x="{x}" y="{y + 3:.1f}" text-anchor="middle" fill="{p['pill_fg']}"
          font-size="9.8" font-weight="600">{html.escape(text)}</text>
    """


def fig1_network_overview() -> str:
    """Whole Counterflare network with 3D cylinder nodes."""
    parts = [
        '<svg id="fig1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 470" style="width:100%;height:auto;font-family:Inter,system-ui,-apple-system,sans-serif;background:#F8FAFC;border-radius:14px;border:1px solid #E2E8F0;">',
        svg_defs(),
        # Zone backdrops
        '<rect x="330" y="24" width="230" height="310" rx="16" fill="#EFF6FF" stroke="#BFDBFE" stroke-dasharray="5,4" stroke-width="1.4" />',
        '<text x="445" y="45" text-anchor="middle" fill="#1E40AF" font-size="11.5" font-weight="700">STAKED EDGE PoP (NEAREST CITY)</text>',
        '<rect x="605" y="54" width="250" height="250" rx="16" fill="#F5F3FF" stroke="#DDD6FE" stroke-dasharray="5,4" stroke-width="1.4" />',
        '<text x="730" y="75" text-anchor="middle" fill="#5B21B6" font-size="11.5" font-weight="700">2-HOP BLINDED PRIVACY BRIDGE</text>',
        # Client cards on left
        card_node(24, 52, 156, 98, "blue", "Human Browser", ["0.25s auto puzzle", "or Qi/QUAI fast pass", "(Zero install / CAPTCHA)"], "EVERYONE PAYS"),
        card_node(24, 184, 156, 98, "amber", "AI Crawler / API", ["Pays per request:", "GPU, $99 Bitaxe,", "or QUAI / Qi"], "MACHINE TRAFFIC"),
        # Internet BGP router cylinder
        cylinder_node(255, 132, 52, 82, "slate", "Internet BGP", ["Glue IPs +", "Anycast Router"], ry=11, rings=2, badge="No Master Server"),
        # Edge PoP stacked cylinders
        cylinder_node(445, 76, 86, 66, "blue", "Port-53 DNS Node", ["Pre-signed DNSSEC", "answers from RAM"], ry=12, rings=2),
        cylinder_node(445, 168, 86, 74, "blue", "Edge Gate & Cache", ["402 Verify + Souin CDN", "+ Coraza Firewall"], ry=12, rings=3),
        cylinder_node(445, 266, 86, 54, "slate", "Local Grant Store", ["Spent proofs & quotas"], ry=11, rings=2),
        # 2-Hop relay cylinders
        cylinder_node(672, 132, 54, 108, "violet", "Hop 2 Relay", ["Knows domain", "No origin IP", "(ASN B)"], ry=11, rings=2),
        cylinder_node(792, 132, 54, 108, "violet", "Hop 1 Guard", ["Sees origin IP", "No domain", "(ASN C / VPN)"], ry=11, rings=2),
        # Hidden Origin cylinder on right
        cylinder_node(972, 116, 82, 136, "emerald", "Hidden Origin", ["Public ports CLOSED", "Holds SSL & DNS", "keys offline", "Outbound tunnel only"], ry=13, rings=3, badge="Your Real Server"),
        # Bottom Quai blockchain cylinder
        cylinder_node(575, 376, 198, 72, "amber", "Quai Cyprus-1 Blockchain (Background Only)", ["Config version hashes  •  Live mining block templates", "Operator QUAI stake  •  Hourly Bandwidth Escrow"], ry=12, rings=2),
        # Arrows: Clients -> BGP -> PoP
        '<path d="M 180 102 C 198 102, 196 152, 203 160" fill="none" stroke="#2563EB" stroke-width="2.2" marker-end="url(#arrow-blue)" />',
        '<path d="M 180 232 C 198 232, 196 190, 203 182" fill="none" stroke="#D97706" stroke-width="2.2" marker-end="url(#arrow-amber)" />',
        '<line x1="307" y1="156" x2="355" y2="112" stroke="#2563EB" stroke-width="2.0" marker-end="url(#arrow-blue)" />',
        '<line x1="307" y1="184" x2="355" y2="202" stroke="#2563EB" stroke-width="2.4" marker-end="url(#arrow-blue)" />',
        # PoP internal link
        '<line x1="445" y1="242" x2="445" y2="254" stroke="#334155" stroke-width="1.8" marker-end="url(#arrow-slate)" />',
        # PoP -> Hop 2 -> Hop 1 <- Origin (outbound dial!)
        '<line x1="531" y1="202" x2="614" y2="188" stroke="#7C3AED" stroke-width="2.3" marker-end="url(#arrow-violet)" />',
        flow_label(573, 168, "Cache miss", "violet"),
        '<line x1="726" y1="186" x2="736" y2="186" stroke="#7C3AED" stroke-width="2.3" marker-end="url(#arrow-violet)" />',
        '<line x1="890" y1="186" x2="848" y2="186" stroke="#059669" stroke-width="2.4" marker-end="url(#arrow-emerald)" />',
        flow_label(912, 276, "Dials OUT only (0 open ports)", "emerald"),
        # Background dashed chain links
        '<path d="M 445 325 L 445 368" fill="none" stroke="#D97706" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#arrow-amber)" />',
        flow_label(345, 355, "Async jobs & config watch (0 ms wait)", "amber"),
        '<path d="M 972 256 C 972 395, 835 412, 777 412" fill="none" stroke="#D97706" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#arrow-amber)" />',
        flow_label(885, 372, "Tunneled vouchers & hashes", "amber"),
        "</svg>",
    ]
    return "\n".join(parts)


def fig2_everyone_pays_flow() -> str:
    """3-Lane 'Everyone Pays' visual flow with cylinder nodes."""
    parts = [
        '<svg id="fig2" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 430" style="width:100%;height:auto;font-family:Inter,system-ui,-apple-system,sans-serif;background:#F8FAFC;border-radius:14px;border:1px solid #E2E8F0;">',
        svg_defs(),
        # Lane backgrounds
        '<rect x="20" y="20" width="665" height="118" rx="12" fill="#EFF6FF" stroke="#BFDBFE" stroke-width="1.2" />',
        '<rect x="20" y="154" width="665" height="118" rx="12" fill="#ECFDF5" stroke="#A7F3D0" stroke-width="1.2" />',
        '<rect x="20" y="288" width="665" height="122" rx="12" fill="#FFF1F2" stroke="#FECDD3" stroke-width="1.2" />',
        # Lane 1: Walletless Human
        card_node(34, 34, 168, 90, "blue", "1. Everyday Browser", ["No wallet, no install", "Visits protected page"], "DEFAULT HUMAN LANE"),
        card_node(242, 34, 195, 90, "blue", "Bounded Browser Puzzle", ["<23 KB page runs WASM", "Scrypt in Web Workers", "Workers stop after solving"], "HTTP 402"),
        card_node(478, 34, 192, 90, "blue", "Scoped Session Grant", ["Short-lived grant", "Request and rate limits"], "ADMITTED"),
        '<line x1="202" y1="79" x2="238" y2="79" stroke="#2563EB" stroke-width="2.2" marker-end="url(#arrow-blue)" />',
        '<line x1="437" y1="79" x2="474" y2="79" stroke="#2563EB" stroke-width="2.2" marker-end="url(#arrow-blue)" />',
        # Lane 2: Fast-Lane (Wallet or $99 Bitaxe / GPU)
        card_node(34, 168, 168, 90, "emerald", "2. Paying Client", ["Wallet or funded API", "payment channel"], "PAID ACCESS"),
        card_node(242, 168, 195, 90, "emerald", "Authorize Payment", ["Qi or QUAI exact payment", "or QUAI channel voucher"], "PUBLISHER PRICING"),
        card_node(478, 168, 192, 90, "emerald", "Premium / API Access", ["Paid requests stay within", "route capacity limits"], "METERED"),
        '<line x1="202" y1="213" x2="238" y2="213" stroke="#059669" stroke-width="2.2" marker-end="url(#arrow-emerald)" />',
        '<line x1="437" y1="213" x2="474" y2="213" stroke="#059669" stroke-width="2.2" marker-end="url(#arrow-emerald)" />',
        # Lane 3: Scraper / Bot Flood
        card_node(34, 304, 168, 90, "rose", "3. Scraper Flood", ["High request volume", "from any source"], "TRAFFIC PRESSURE"),
        card_node(242, 304, 195, 90, "rose", "Enforce Capacity", ["Bound requests, concurrency", "and outgoing traffic"], "APPLIES TO PAID TRAFFIC"),
        card_node(478, 304, 192, 90, "rose", "Shed Excess Traffic", ["429 for quota limits", "503 for origin overload"], "PROTECT THE ORIGIN"),
        '<line x1="202" y1="349" x2="238" y2="349" stroke="#E11D48" stroke-width="2.2" marker-end="url(#arrow-rose)" />',
        '<line x1="437" y1="349" x2="474" y2="349" stroke="#E11D48" stroke-width="2.2" marker-end="url(#arrow-rose)" />',
        # Right side cylinders receiving verified traffic & shares
        cylinder_node(786, 84, 82, 92, "blue", "Edge Cache & WAF", ["Serves cached pages", "at RAM speed (0 hops)", "before touching origin"], ry=13, rings=3, badge="Edge Data Plane"),
        cylinder_node(986, 84, 70, 92, "emerald", "Origin App", ["Receives traffic", "within its limits"], ry=12, rings=2),
        cylinder_node(892, 286, 132, 92, "amber", "Site Owner Quai Wallet", ["Receives settled payments", "and any credited", "mining rewards"], ry=13, rings=3, badge="Tracked Separately"),
        # Arrows into right cylinders
        '<path d="M 670 79 L 701 115" fill="none" stroke="#2563EB" stroke-width="2.3" marker-end="url(#arrow-blue)" />',
        '<path d="M 670 213 L 701 148" fill="none" stroke="#059669" stroke-width="2.3" marker-end="url(#arrow-emerald)" />',
        '<line x1="868" y1="130" x2="912" y2="130" stroke="#059669" stroke-width="2.3" marker-end="url(#arrow-emerald)" />',
        '<path d="M 670 228 C 720 228, 730 315, 756 322" fill="none" stroke="#D97706" stroke-width="2.2" marker-end="url(#arrow-amber)" />',
        "</svg>",
    ]
    return "\n".join(parts)


def fig3_dns_and_discovery() -> str:
    """How browsers find the nearest server without a central directory + failover."""
    parts = [
        '<svg id="fig3" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 390" style="width:100%;height:auto;font-family:Inter,system-ui,-apple-system,sans-serif;background:#F8FAFC;border-radius:14px;border:1px solid #E2E8F0;">',
        svg_defs(),
        # Top: 2 visitors in different countries
        card_node(26, 46, 162, 86, "blue", "Visitor in Berlin", ["Types yoursite.com", "in normal Safari/Chrome"], "EUROPE"),
        card_node(26, 250, 162, 86, "emerald", "Visitor in Tokyo", ["Types yoursite.com", "in normal Safari/Chrome"], "ASIA-PACIFIC"),
        # Step 1: Root .com TLD Glue cylinder
        cylinder_node(292, 144, 74, 96, "slate", ".com Glue DNS", ["ns1 = 198.51.100.53", "ns2 = 203.0.113.53", "(Standard TLD root)"], ry=12, rings=2, badge="1. Domain Glue IPs"),
        # Step 2: Anycast Pool A (shared IP across cities!)
        '<rect x="446" y="22" width="376" height="346" rx="16" fill="#EFF6FF" stroke="#93C5FD" stroke-dasharray="5,4" stroke-width="1.5" />',
        '<text x="634" y="44" text-anchor="middle" fill="#1E3A8A" font-size="11.2" font-weight="700">2. SHARED ANYCAST IP BLOCKS (POOL A + BACKUP POOL B)</text>',
        cylinder_node(550, 86, 80, 82, "blue", "Frankfurt PoP", ["Validator Shop ASN", "3 fiber hops away"], ry=12, rings=2, badge="Pool A • Europe"),
        cylinder_node(550, 252, 80, 82, "emerald", "Tokyo PoP", ["Indie Cloud ASN", "2 fiber hops away"], ry=12, rings=2, badge="Pool A • Asia"),
        cylinder_node(728, 168, 78, 84, "violet", "Pool B Backup", ["203.0.113.x (Separate", "operators & IP block)"], ry=12, rings=2, badge="Auto 250ms Failover"),
        # Step 3: Peer mesh cylinder on Quai
        cylinder_node(956, 142, 92, 106, "amber", "Quai Operator List", ["OperatorRegistry:", "Staked keys, IPs,", "& P2P sync peers", "(No master API!)"], ry=13, rings=3, badge="3. How PoPs Find Each Other"),
        # Arrows
        '<path d="M 188 89 C 210 89, 210 168, 216 175" fill="none" stroke="#475569" stroke-width="2.0" marker-end="url(#arrow-slate)" />',
        '<path d="M 188 293 C 210 293, 210 215, 216 208" fill="none" stroke="#475569" stroke-width="2.0" marker-end="url(#arrow-slate)" />',
        '<path d="M 366 172 L 466 128" fill="none" stroke="#2563EB" stroke-width="2.4" marker-end="url(#arrow-blue)" />',
        flow_label(422, 118, "BGP nearest", "blue"),
        '<path d="M 366 212 L 466 286" fill="none" stroke="#059669" stroke-width="2.4" marker-end="url(#arrow-emerald)" />',
        flow_label(422, 272, "BGP nearest", "emerald"),
        # Failover dashed lines to Pool B
        '<line x1="625" y1="138" x2="646" y2="185" stroke="#7C3AED" stroke-width="1.8" stroke-dasharray="4,3" marker-end="url(#arrow-violet)" />',
        '<line x1="625" y1="278" x2="646" y2="232" stroke="#7C3AED" stroke-width="1.8" stroke-dasharray="4,3" marker-end="url(#arrow-violet)" />',
        # Quai P2P sync links
        '<line x1="863" y1="175" x2="806" y2="198" stroke="#D97706" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#arrow-amber)" />',
        '<path d="M 863 160 C 800 95, 690 95, 628 112" fill="none" stroke="#D97706" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#arrow-amber)" />',
        '<path d="M 863 228 C 800 305, 690 305, 628 295" fill="none" stroke="#D97706" stroke-width="1.8" stroke-dasharray="5,4" marker-end="url(#arrow-amber)" />',
        "</svg>",
    ]
    return "\n".join(parts)


def fig4_economics_cylinders() -> str:
    """Money & mining flow across all participants using cylinder nodes."""
    parts = [
        '<svg id="fig4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 410" style="width:100%;height:auto;font-family:Inter,system-ui,-apple-system,sans-serif;background:#F8FAFC;border-radius:14px;border:1px solid #E2E8F0;">',
        svg_defs(),
        # Left: Traffic payers
        card_node(24, 48, 190, 118, "amber", "Scrapers, AI Agents & Users", [
            "• Browsers: 0.25s puzzle or Qi/QUAI",
            "• $99 Bitaxe / GPU: <0.1s proof",
            "• AI Crawlers: $0.0005-$0.005/req",
        ], "INCOMING TRAFFIC"),
        card_node(24, 232, 190, 118, "emerald", "Website / API Owner", [
            "• Saves 70-90% vs. Cloudflare",
            "• Free Tier: $0 out of pocket",
            "• CDN Tier: ~$6/TB in QUAI",
        ], "SITE OWNER"),
        # Middle Cylinders: Mining Rewards vs Bandwidth Escrow
        cylinder_node(395, 68, 102, 102, "amber", "Quai Mining & Fast-Lane", [
            "100% of winning workshares",
            "+ Qi / QUAI API payments",
            "(0% middleman cut)",
        ], ry=13, rings=3, badge="x402 Revenue Stream"),
        cylinder_node(395, 250, 102, 102, "blue", "Bandwidth Escrow", [
            "Capped QUAI deposit on chain",
            "Unpaid bot floods = $0 billed",
            "Settled in hourly batches",
        ], ry=13, rings=3, badge="CDN & DNS Funding"),
        # Right Cylinders: Infrastructure earners
        cylinder_node(735, 58, 108, 86, "blue", "10G Edge PoP Nodes", [
            "90% of Bandwidth Escrow",
            "+ Free-Tier bot workshares",
            "(+$1.2K to +$5.5K/mo net)",
        ], ry=13, rings=3, badge="5+ Independent Operators"),
        cylinder_node(735, 184, 108, 76, "violet", "DNS & Relay Glue Nodes", [
            "Port-53 retainer & 2-hop",
            "tunnel shares (+$80-$400/mo)",
        ], ry=12, rings=2),
        cylinder_node(735, 298, 108, 74, "slate", "Watchtower Auditors", [
            "3-5% audit fee + 20-30%",
            "bounty on slashed cheaters",
        ], ry=12, rings=2),
        # Far right outcome card
        card_node(890, 128, 166, 152, "emerald", "Net Site Result", [
            "AI-scraped docs &",
            "APIs flip from a",
            "$500-$2,000/mo",
            "cloud bill into",
            "net monthly profit.",
        ], "THE FLYWHEEL"),
        # Arrows
        '<line x1="214" y1="108" x2="289" y2="115" stroke="#D97706" stroke-width="2.4" marker-end="url(#arrow-amber)" />',
        # Mining cylinder -> Site Owner (loop back!) & Free-tier PoP
        '<path d="M 330 165 C 280 205, 245 215, 216 250" fill="none" stroke="#059669" stroke-width="2.4" marker-end="url(#arrow-emerald)" />',
        flow_label(280, 198, "Paid sites keep 100%", "emerald"),
        '<line x1="497" y1="108" x2="623" y2="98" stroke="#D97706" stroke-width="2.0" stroke-dasharray="5,3" marker-end="url(#arrow-amber)" />',
        flow_label(560, 82, "Free-Tier sites only", "amber"),
        # Site Owner -> Bandwidth Escrow -> Operators / Glue / Watchtowers
        '<line x1="214" y1="296" x2="289" y2="298" stroke="#2563EB" stroke-width="2.4" marker-end="url(#arrow-blue)" />',
        '<path d="M 497 278 C 565 278, 575 118, 623 112" fill="none" stroke="#2563EB" stroke-width="2.4" marker-end="url(#arrow-blue)" />',
        '<path d="M 497 298 C 560 298, 575 224, 623 224" fill="none" stroke="#7C3AED" stroke-width="2.1" marker-end="url(#arrow-violet)" />',
        '<path d="M 497 318 C 560 318, 575 336, 623 336" fill="none" stroke="#475569" stroke-width="2.0" marker-end="url(#arrow-slate)" />',
        '<line x1="843" y1="105" x2="886" y2="175" stroke="#059669" stroke-width="1.8" stroke-dasharray="4,3" marker-end="url(#arrow-emerald)" />',
        "</svg>",
    ]
    return "\n".join(parts)


def build_html(f1: str, f2: str, f3: str, f4: str) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Counterflare — Plain-Language Visual Guide</title>
<style>
  @page {{
    size: letter;
    margin: 0.55in 0.58in 0.60in 0.58in;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #0F172A;
    background: #FFFFFF;
    font-size: 10.4pt;
    line-height: 1.54;
  }}
  .container {{
    max-width: 920px;
    margin: 0 auto;
  }}
  .hero {{
    padding: 20px 24px;
    border-radius: 14px;
    background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%);
    color: #F8FAFC;
    margin-bottom: 18px;
  }}
  .eyebrow {{
    display: inline-block;
    font-size: 8.5pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #93C5FD;
    margin-bottom: 6px;
  }}
  .hero h1 {{
    margin: 0 0 8px 0;
    font-size: 20pt;
    line-height: 1.18;
    letter-spacing: -0.02em;
  }}
  .hero p {{
    margin: 0;
    color: #CBD5E1;
    font-size: 10.5pt;
    line-height: 1.48;
  }}
  h2 {{
    font-size: 14pt;
    margin: 22px 0 8px 0;
    color: #0F172A;
    letter-spacing: -0.015em;
    border-bottom: 2px solid #E2E8F0;
    padding-bottom: 5px;
    page-break-after: avoid;
  }}
  h3 {{
    font-size: 11.2pt;
    margin: 14px 0 5px 0;
    color: #1E293B;
    page-break-after: avoid;
  }}
  p {{ margin: 0 0 9px 0; color: #334155; }}
  ul, ol {{ margin: 4px 0 11px 0; padding-left: 20px; color: #334155; }}
  li {{ margin-bottom: 4px; }}
  strong {{ color: #0F172A; }}
  code {{
    font-family: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 9.2pt;
    background: #F1F5F9;
    padding: 1px 5px;
    border-radius: 4px;
    color: #0F172A;
  }}
  a {{ color: #2563EB; text-decoration: none; }}
  .grid-3 {{
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
    margin: 12px 0 16px 0;
  }}
  .card {{
    padding: 13px 15px;
    border-radius: 11px;
    background: #F8FAFC;
    border: 1px solid #E2E8F0;
    break-inside: avoid;
  }}
  .card h4 {{
    margin: 0 0 5px 0;
    font-size: 10.4pt;
    color: #0F172A;
  }}
  .card p {{
    margin: 0;
    font-size: 9.5pt;
    line-height: 1.44;
    color: #475569;
  }}
  .callout {{
    padding: 12px 16px;
    border-radius: 10px;
    background: #EFF6FF;
    border-left: 4px solid #2563EB;
    margin: 12px 0;
    break-inside: avoid;
  }}
  .callout p {{ margin: 0; font-size: 9.8pt; color: #1E3A8A; }}
  .figure-box {{
    margin: 14px 0 16px 0;
    break-inside: avoid;
  }}
  .caption {{
    margin-top: 6px;
    font-size: 9pt;
    color: #64748B;
    text-align: center;
  }}
  table {{
    width: 100%;
    border-collapse: collapse;
    margin: 10px 0 16px 0;
    font-size: 9.2pt;
    break-inside: avoid;
  }}
  th {{
    background: #F1F5F9;
    color: #0F172A;
    text-align: left;
    padding: 7px 9px;
    border-bottom: 2px solid #CBD5E1;
    font-weight: 700;
  }}
  td {{
    padding: 7px 9px;
    border-bottom: 1px solid #E2E8F0;
    color: #334155;
    vertical-align: top;
  }}
  tr:nth-child(even) td {{ background: #FAFBFD; }}
  .page-break {{ page-break-before: always; }}
  .footer-note {{
    margin-top: 18px;
    padding-top: 10px;
    border-top: 1px solid #E2E8F0;
    font-size: 8.8pt;
    color: #64748B;
  }}
</style>
</head>
<body>
<div class="container">

  <div class="hero">
    <div class="eyebrow">Counterflare • Plain-Language Visual Guide</div>
    <h1>Protect Websites Without CAPTCHAs and Meter Paid API Access</h1>
    <p>An easy-reading companion to the formal 7-layer IEEE engineering specification—explaining how Counterflare protects websites and APIs, hides your server's IP address, routes browsers without a central master server, and pays everyone who runs the network.</p>
  </div>

  <h2>1. What Counterflare Is (in Plain English)</h2>
  <p>Today, one company sits in front of roughly a fifth of the web. If it pushes one bad configuration update, millions of sites go dark at once. Meanwhile, AI crawlers scrape websites for free, site owners pay steep monthly WAF and bandwidth bills, and real humans get stuck clicking fire hydrants and traffic lights.</p>
  <p><strong>Counterflare flips that model on its head with three simple rules:</strong></p>

  <div class="grid-3">
    <div class="card">
      <h4>1. Protected Pages Require Admission</h4>
      <p>Ordinary browsers solve a small puzzle without a wallet, plugin, or CAPTCHA. Operators can meter paid APIs separately.</p>
    </div>
    <div class="card">
      <h4>2. No Single Company in the Middle</h4>
      <p>Start by running Counterflare as free open-source software on your own server or Vercel app. When you want global CDN &amp; DDoS scale, independent bare-metal operators serve your traffic while your SSL &amp; DNS keys never leave your server.</p>
    </div>
    <div class="card">
      <h4>3. Your Real Server IP Stays Invisible</h4>
      <p>Your origin server closes all public ports and dials <em>out</em> through a 2-hop blinded tunnel—so neither attackers nor the edge operators serving your site ever learn your real IP address.</p>
    </div>
  </div>

  <div class="figure-box">
    {f1}
    <div class="caption"><strong>Visualizer 1 — The Counterflare Network at a Glance:</strong> Visitors connect to the physically nearest Edge PoP cylinder. Fast cache hits never leave the PoP; cache misses travel through a 2-hop privacy bridge to your closed-port server. Live requests never wait on the blockchain.</div>
  </div>

  <div class="callout">
    <p><strong>Golden Speed Rule — Live Traffic Never Waits on the Blockchain:</strong> Every DNS lookup, cached file, session cookie, and puzzle check runs in local server RAM in microseconds. The Quai blockchain works quietly in the background to supply mining block templates, sync config version hashes, and settle operator payouts in hourly batches.</p>
  </div>

  <div class="page-break"></div>

  <h2>2. Browser Admission, Paid APIs, and Traffic Limits</h2>
  <p>Protected routes require a valid grant or payment even when a request arrives from a residential IP with a familiar TLS fingerprint. The puzzle adds a cost to opening a session. Mining hardware can solve it quickly, so every session stays subject to traffic limits.</p>

  <div class="figure-box">
    {f2}
    <div class="caption"><strong>Visualizer 2. Browser admission, paid API access, and overload handling.</strong></div>
  </div>

  <ul>
    <li><strong>Everyday Browsers.</strong> On your first visit, the edge sends a <code>&lt;23 KB</code> self-solving webpage (<code>HTTP 402</code>). Your browser solves a bounded <code>Scrypt</code> puzzle, then stops the workers and receives a short-lived, scoped grant. Only eligible shares submitted on live jobs can go on to earn a Quai payout.</li>
    <li><strong>The <code>Qi</code> / <code>QUAI</code> Wallet Fast-Lane (0 Hashing):</strong> Visitors with a Quai wallet (or API callers using <a href="https://github.com/x402-foundation/x402/blob/main/specs/schemes/batch-settlement/scheme_batch_settlement.md#use-cases">batched cumulative vouchers</a> or <a href="https://github.com/x402-foundation/x402/issues/2273">metered streaming top-ups</a>) skip the puzzle completely. Paying just <strong><code>$0.001</code></strong> covers <code>5 MB</code> of CDN bandwidth <strong>33&times; over</strong>—unlocking ad-free articles and downloads with no signup or credit card.</li>
    <li><strong>Scraper Floods and Hardware Clients.</strong> Shield holds the browser puzzle fixed. During a surge, eligible returning visitors get a reserved share, new visitors can wait at the edge, and paid API calls stay within their own budget. Unsolved requests earn no mining revenue.</li>
  </ul>

  <h2>3. How Browsers Find You (With Zero Extensions or Master Servers)</h2>
  <p>A common question: <em>"If there's no central Cloudflare company and visitors don't install a browser extension, how does Safari or Chrome know which independent server to talk to?"</em></p>
  <p>It uses two standard features built into the Internet backbone since the 1990s: <strong>Domain Glue Records</strong> and <strong>BGP Anycast</strong>.</p>

  <div class="figure-box">
    {f3}
    <div class="caption"><strong>Visualizer 3 — Zero-Master-Server Routing:</strong> Multiple staked operators around the world announce the exact same Anycast IP block. Internet fiber routers automatically send each visitor to the closest city, while backup Pool B catches failovers in ~250 ms.</div>
  </div>

  <ol>
    <li><strong>Glue IPs at Your Domain Registrar (<code>$0</code> extra):</strong> Instead of pointing your domain at <code>ns.cloudflare.com</code>, you set glue records under your own name (<code>ns1.yoursite.com = 198.51.100.53</code>, <code>ns2 = 203.0.113.53</code>) at Namecheap, Porkbun, or Route53.</li>
    <li><strong>1 IP = 5 Cities Worldwide (BGP Anycast):</strong> Five independent data-center operators (in Virginia, Frankfurt, Tokyo, Los Angeles, and S&atilde;o Paulo—the same type of bare-metal teams that run Quai miners, Solana/ETH validators, and regional VPS hosts) all legally announce <code>198.51.100.0/24</code> via BGP. Your ISP's own routers automatically send Berlin visitors to Frankfurt and Japanese visitors to Tokyo.</li>
    <li><strong>How Servers Find Each Other Without a Company API:</strong> Just like Bitcoin or Quai nodes, every staked operator posts its public key and sync address in the <code>OperatorRegistry</code> smart contract on Quai. New servers read the roster straight from a local Quai node and connect peer-to-peer.</li>
    <li><strong>How Your Origin IP Stays Hidden From Those Operators:</strong> Your origin server closes ports <code>80</code> and <code>443</code> completely and dials <em>out</em> through <strong>Hop 1 (Guard)</strong> to <strong>Hop 2 (Rendezvous)</strong>. Hop 1 sees your server's IP but has no idea which website is inside the encrypted pipe; Hop 2 and the Edge PoPs know your website name, but only ever see Hop 1's IP.</li>
  </ol>

  <div class="page-break"></div>

  <h2>4. Who Pays Whom: Cloudflare Cost Comparison &amp; Operator Earnings</h2>
  <p>Let's look at real physics and real dollars—no token-printing hype:</p>
  <ul>
    <li><strong>How We Fund Traffic.</strong> Publisher fees, funded API usage, or bandwidth escrow cover delivery costs. Actual mining payouts are a separate rebate. A valid browser proof may earn no reward, and even paid traffic uses capacity.</li>
    <li><strong>Zero-Wallet Day 1 for Regular Developers:</strong> If you deploy Counterflare without pasting a crypto wallet, it auto-generates a local receive-only Quai key on your server. You use it purely to block bots—and sweep any won Quai rewards later whenever you want.</li>
  </ul>

  <div class="figure-box">
    {f4}
    <div class="caption"><strong>Visualizer 4 — Complete Money &amp; Mining Flywheel:</strong> Paid-tier websites keep 100% of their mining &amp; API earnings and pay ~$6/TB for guaranteed global CDN delivery (75–90% below cloud CDNs). Free-tier indie sites pay $0 and let the serving PoP keep bot workshares.</div>
  </div>

  <h3>A. Site Owners: What It Costs vs. Cloudflare (and What You Make Back)</h3>
  <table>
    <thead>
      <tr>
        <th>Website / App Type</th>
        <th>Typical Cloudflare / Cloud Bill</th>
        <th>Counterflare Gross Cost</th>
        <th>Est. <code>x402</code> Earned Back</th>
        <th>Net Monthly Result</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>1. Self-Hosted Software (Tools 1–7)</strong><br/><em>Own VPS, Docker, or Vercel</em></td>
        <td><strong>$20 – $250+/mo</strong><br/><em>(CF Pro / Business)</em></td>
        <td><strong>$0/mo</strong><br/><em>(Free open-source software)</em></td>
        <td><strong>+$0 to +$500+/mo</strong><br/><em>(100% of bot/API shares)</em></td>
        <td><strong>$0 bill + 100% of bot/API upside</strong></td>
      </tr>
      <tr>
        <td><strong>2. Small Indie Site / Blog</strong><br/><em>(&lt;1 TB/mo, light traffic)</em></td>
        <td><strong>$0 – $25/mo</strong><br/><em>(No Bot Mgmt/API Shield on Free)</em></td>
        <td><strong>$0/mo</strong><br/><em>(Work-Funded Free Edge Tier)</em></td>
        <td><strong>$0/mo</strong> <em>(PoP keeps <code>402</code> shares to fund free CDN)</em></td>
        <td><strong>$0/mo</strong> <em>(Full CDN + WAF + bot wall)</em></td>
      </tr>
      <tr>
        <td><strong>3. AI-Scraped Docs / News Site</strong><br/><em>(15 TB/mo + 10M AI crawls)</em></td>
        <td><strong>$250 – $600/mo</strong> <em>(CF Biz)</em><br/><strong>$1,200 – $2,200/mo</strong> <em>(Vercel/AWS)</em></td>
        <td><strong>~$95 – $115/mo</strong><br/><em>(~$6/TB Bandwidth Escrow)</em></td>
        <td><strong>+$1,500 – $2,500/mo</strong><br/><em>(20% of crawls pay $0.001)</em></td>
        <td><strong>+$1,400 to +$2,400/mo net profit</strong></td>
      </tr>
      <tr>
        <td><strong>4. Keyless Public AI / Data API</strong><br/><em>(25M agent calls/mo)</em></td>
        <td><strong>$200 – $1,500/mo</strong><br/><em>(Stripe can't bill $0.001 calls)</em></td>
        <td><strong>~$40 – $120/mo</strong></td>
        <td><strong>+$12,500 – $50,000/mo</strong><br/><em>($0.0005–$0.002 / call)</em></td>
        <td><strong>+$12,400 to +$49,800/mo</strong> <em>(No API keys)</em></td>
      </tr>
      <tr>
        <td><strong>5. Large SaaS / Media Platform</strong><br/><em>(200 TB/mo human assets)</em></td>
        <td><strong>$3,500 – $12,000+/mo</strong> <em>(CF Ent.)</em><br/><strong>$7,000 – $18,000/mo</strong> <em>(AWS)</em></td>
        <td><strong>~$1,100 – $1,400/mo</strong><br/><em>(Unpaid floods billed $0)</em></td>
        <td><strong>+$50 – $2,000+/mo</strong><br/><em>(Lotto shares + Qi passes)</em></td>
        <td><strong>70–90%+ lower net infra bill</strong></td>
      </tr>
    </tbody>
  </table>

  <h3>B. What Visitors, Glue Nodes &amp; Edge Operators Pay and Earn</h3>
  <table>
    <thead>
      <tr>
        <th>Participant / Node Role</th>
        <th>Out-of-Pocket Cost</th>
        <th>What They Get or Earn (Design Estimates*)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Human Browser Visitor</strong></td>
        <td><strong>$0 wallet required</strong> (~0.25s puzzle &approx; <code>$0.0000001</code> battery) <em>or</em> <strong>$0.001–$0.05</strong> <code>Qi</code>/<code>QUAI</code> instant pass</td>
        <td>Zero CAPTCHAs, zero cross-site tracking, <code>0%</code> CPU while reading, optional ad-free pages.</td>
      </tr>
      <tr>
        <td><strong>Power User (<code>$99</code> Bitaxe / GPU)</strong></td>
        <td><strong>$0 wallet spend</strong> (~$0.0001 home electricity/call)</td>
        <td><code>&lt;100 ms</code> account-free physical "Fast-Pass" across paid APIs and websites.</td>
      </tr>
      <tr>
        <td><strong>10G Bare-Metal Edge PoP</strong><br/><em>(Data-center server + BGP ASN)</em></td>
        <td><strong>$900 – $1,300/mo</strong> server rent + refundable <code>QUAI</code> stake</td>
        <td><strong>+$700–$1,300/mo net</strong> early fill (~10% pipe) &rarr; <strong>+$4,000–$5,500/mo net</strong> steady fill (~30% pipe; <strong>+$1.2K–$2K/mo</strong> long-term equilibrium).</td>
      </tr>
      <tr>
        <td><strong>Port-53 DNS Glue Node</strong><br/><em>(Serves <code>ns1..ns2</code> glue IPs)</em></td>
        <td><strong>$0 extra box</strong> on 10G PoP (+ ~$28/mo share of <code>/24</code> IP lease), or <strong>$70–$180/mo</strong> standalone</td>
        <td>Earns capped DNS retainer weighted by Watchtower uptime (~$0.15–$0.30/1M queries, half of Route53), netting <strong>+$100–$400/mo</strong>.</td>
      </tr>
      <tr>
        <td><strong>2-Hop Privacy Relay Glue Node</strong><br/><em>(No BGP or ASN needed!)</em></td>
        <td><strong>$4–$6/mo</strong> private VPS (site-owned) or <strong>$40–$150/mo</strong> community relay VPS + stake</td>
        <td>Community relay operators earn origin-tunnel bandwidth shares, netting <strong>+$80–$250/mo profit</strong> (easiest entry node).</td>
      </tr>
      <tr>
        <td><strong>Watchtower Auditor Node</strong></td>
        <td><strong>$15 – $30/mo</strong> lightweight VPS</td>
        <td>Shares 3–5% audit pool (<strong>+$50–$250/mo</strong>) + <strong>20–30% bounty</strong> when catching a cheating PoP's signed receipt.</td>
      </tr>
    </tbody>
  </table>

  <h2>5. How It Rolls Out: Use 1–7 Today With $0 Hardware, Scale to 8–12 Next</h2>
  <table>
    <thead>
      <tr>
        <th>Ships Out-of-the-Box in Pure Software ($0 Hardware Run by Us)</th>
        <th>Added by the Global Staked Edge Network (Bare-Metal PoPs)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>
          <strong>1. Turnstile Replacement</strong> (<code>&lt;23 KB</code> <code>402</code> page + form widget + <code>x402Fetch</code>)<br/>
          <strong>2. Bot Management</strong> (Fixed work admission and verified exemptions)<br/>
          <strong>3. API Shield</strong> (Keyless per-call <code>work</code>, L1 <code>QUAI</code>/<code>Qi</code>, and <a href="https://github.com/x402-foundation/x402/blob/main/specs/schemes/batch-settlement/scheme_batch_settlement_evm.md#channel-creation-and-deposits">batched channel vouchers</a>)<br/>
          <strong>4. Web Application Firewall</strong> (Open-source <code>Coraza</code> OWASP rules run <em>after</em> payment)<br/>
          <strong>5. Rate Limiting</strong> (Bounded browser difficulty plus capacity limits that apply to paid traffic)<br/>
          <strong>6. Auto SSL/TLS</strong> (Built-in Caddy Let's Encrypt TLS 1.3, HTTP/2 &amp; HTTP/3)<br/>
          <strong>7. Waiting Room</strong> (Bounded waiting room for anonymous visitors)
        </td>
        <td>
          <strong>8. Global Edge CDN</strong> (<code>Souin</code> RAM/NVMe cache with signed integrity receipts)<br/>
          <strong>9. Decentralized Port-53 DNS</strong> (Offline-signed <code>DNSSEC</code> across multiple ASNs)<br/>
          <strong>10. L3/L4 Volumetric DDoS Scrubbing</strong> (Wire-speed NIC <code>eBPF/XDP</code> packet drop)<br/>
          <strong>11. Multi-Region Load Balancing</strong> (Automatic Anycast + health-checked failover)<br/>
          <strong>12. Blinded Smart Routing</strong> (Persistent multiplexed 2-hop WireGuard/QUIC relays)
        </td>
      </tr>
    </tbody>
  </table>

  <div class="footer-note">
    <strong>*Note on Current Prototype vs. Analytical Targets:</strong> The <code>3.1 KB</code> WebAssembly Scrypt solver, <code>22.9 KB</code> self-solving <code>402</code> webpage, single-owner replay protection, immutable session grants, and local proxy gate are built and browser-tested today. Global multi-ASN throughput, server verification latencies, EVM slashing gas costs, and monthly operator profit ranges are analytical design models to be benchmarked across pilot hardware and Quai Cyprus-1. For formal wire equations and protocol invariants, see <code>COUNTERFLARE-IEEE-7-LAYER-SPEC.pdf</code>.
  </div>

</div>
</body>
</html>
"""


def main() -> None:
    f1 = fig1_network_overview()
    f2 = fig2_everyone_pays_flow()
    f3 = fig3_dns_and_discovery()
    f4 = fig4_economics_cylinders()

    (FIG_DIR / "plain_fig1_network.svg").write_text(f1, encoding="utf-8")
    (FIG_DIR / "plain_fig2_everyone_pays.svg").write_text(f2, encoding="utf-8")
    (FIG_DIR / "plain_fig3_dns_discovery.svg").write_text(f3, encoding="utf-8")
    (FIG_DIR / "plain_fig4_economics.svg").write_text(f4, encoding="utf-8")

    html_doc = build_html(f1, f2, f3, f4)
    (OUT_DIR / "COUNTERFLARE-VISUAL-EXPLAINER.html").write_text(html_doc, encoding="utf-8")
    print("Wrote 4 SVG visualizers and COUNTERFLARE-VISUAL-EXPLAINER.html")


if __name__ == "__main__":
    main()
