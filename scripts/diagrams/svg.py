# Tiny SVG builder for clean, Eraser-style diagrams.
from xml.sax.saxutils import escape as esc
FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif"
MONO = "'JetBrains Mono', 'SFMono-Regular', Menlo, Consolas, monospace"
PAL = {
  'ink': '#0f172a', 'sub': '#475569', 'mute': '#94a3b8', 'line': '#cbd5e1', 'bg': '#ffffff',
  'green': ('#ecfdf5', '#10b981', '#065f46'), 'blue': ('#eff6ff', '#3b82f6', '#1e3a8a'),
  'violet': ('#f5f3ff', '#8b5cf6', '#4c1d95'), 'amber': ('#fffbeb', '#f59e0b', '#78350f'),
  'slate': ('#f8fafc', '#94a3b8', '#0f172a'), 'rose': ('#fff1f2', '#f43f5e', '#881337'),
  'cyan': ('#ecfeff', '#06b6d4', '#164e63'),
}
class SVG:
    def __init__(s, w, h, title):
        s.w, s.h, s.el = w, h, []
        s.title = title
    def add(s, x): s.el.append(x)
    def text(s, x, y, t, size=13, color=None, weight=400, anchor='start', mono=False, italic=False):
        s.add(f'<text x="{x}" y="{y}" font-family="{MONO if mono else FONT}" font-size="{size}" font-weight="{weight}" fill="{color or PAL["ink"]}" text-anchor="{anchor}"{" font-style=\"italic\"" if italic else ""}>{esc(t)}</text>')
    def group(s, x, y, w, h, title, tone, subtitle=None):
        fill, stroke, ink = PAL[tone]
        s.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="16" fill="{fill}" stroke="{stroke}" stroke-width="1.5" stroke-dasharray="6 5"/>')
        s.add(f'<rect x="{x+16}" y="{y-12}" width="{len(title)*7.6+28}" height="24" rx="12" fill="{stroke}"/>')
        s.text(x+30, y+4.5, title, 12.5, '#ffffff', 700)
        if subtitle: s.text(x+w-16, y+22, subtitle, 11, ink, 500, 'end')
    def node(s, x, y, w, h, title, lines=(), tone='slate', icon=None, mono_lines=False):
        fill, stroke, ink = PAL[tone]
        s.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="#ffffff" stroke="{stroke}" stroke-width="1.6" filter="url(#sh)"/>')
        tx = x + 16
        if icon:
            s.add(f'<rect x="{x+14}" y="{y+14}" width="30" height="30" rx="9" fill="{fill}" stroke="{stroke}" stroke-width="1"/>')
            s.text(x+29, y+34.5, icon, 15, ink, 700, 'middle')
            tx = x + 54
        s.text(tx, y+27, title, 14, PAL['ink'], 700)
        for i, l in enumerate(lines):
            s.text(tx, y+46+i*17, l, 11.5 if mono_lines else 12, PAL['sub'], 400, mono=mono_lines)
    def arrow(s, pts, label=None, tone='slate', dashed=False, lx=None, ly=None, both=False):
        stroke = PAL[tone][1] if tone in PAL and isinstance(PAL[tone], tuple) else PAL['sub']
        d = 'M ' + ' L '.join(f'{x} {y}' for x, y in pts)
        mid = tone
        s.add(f'<path d="{d}" fill="none" stroke="{stroke}" stroke-width="1.8"{" stroke-dasharray=\"5 5\"" if dashed else ""} marker-end="url(#a-{mid})"{f" marker-start=\"url(#s-{mid})\"" if both else ""} stroke-linejoin="round"/>')
        if label:
            if lx is None:
                (x1, y1), (x2, y2) = pts[len(pts)//2 - 1], pts[len(pts)//2]
                lx, ly = (x1+x2)/2, (y1+y2)/2
            w = len(label)*6.4 + 18
            s.add(f'<rect x="{lx-w/2}" y="{ly-11}" width="{w}" height="22" rx="11" fill="#ffffff" stroke="{stroke}" stroke-width="1"/>')
            s.text(lx, ly+4, label, 11, PAL[tone][2] if isinstance(PAL.get(tone), tuple) else PAL['sub'], 600, 'middle')
    def badge(s, x, y, n, tone):
        fill, stroke, ink = PAL[tone]
        s.add(f'<circle cx="{x}" cy="{y}" r="11" fill="{stroke}"/>')
        s.text(x, y+4, str(n), 11.5, '#ffffff', 700, 'middle')
    def render(s):
        markers = ''
        for k, v in PAL.items():
            if isinstance(v, tuple):
                markers += f'<marker id="a-{k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{v[1]}"/></marker>'
                markers += f'<marker id="s-{k}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{v[1]}"/></marker>'
        defs = (f'<defs>{markers}<filter id="sh" x="-10%" y="-10%" width="120%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#0f172a" flood-opacity="0.08"/></filter>'
                f'<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r="1.2" fill="#e2e8f0"/></pattern></defs>')
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {s.w} {s.h}" width="{s.w}" height="{s.h}" role="img" aria-label="{esc(s.title)}">'
                f'<title>{esc(s.title)}</title>{defs}<rect width="{s.w}" height="{s.h}" fill="#ffffff"/><rect width="{s.w}" height="{s.h}" fill="url(#dots)"/>'
                + ''.join(s.el) + '</svg>')
