"""Generate the optical illustration as static, resolution-independent SVG."""
from math import cos, sin, tau

def illustration():
    parts = ['''<svg xmlns="http://www.w3.org/2000/svg" width="800" height="640" viewBox="0 0 800 640">
    <defs>
      <linearGradient id="glass" x1="0" x2=".95" y1=".1" y2=".75">
        <stop stop-color="#f8f6ff"/><stop offset=".14" stop-color="#9782ff"/><stop offset=".34" stop-color="#44379c"/>
        <stop offset=".53" stop-color="#a889ff"/><stop offset=".72" stop-color="#493fbf"/><stop offset=".93" stop-color="#beb1ff"/><stop offset="1" stop-color="#fcf6ff"/>
      </linearGradient>
      <linearGradient id="beam" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="800" y2="0">
        <stop stop-color="#6756cf" stop-opacity="0"/><stop offset=".24" stop-color="#9286ff"/><stop offset=".50" stop-color="#fdfaff"/>
        <stop offset=".66" stop-color="#c5afff"/><stop offset=".88" stop-color="#8267ff"/><stop offset="1" stop-color="#5a49d1" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="halo"><stop stop-color="#9777ff" stop-opacity=".64"/><stop offset=".48" stop-color="#6243e4" stop-opacity=".29"/><stop offset="1" stop-color="#4435bc" stop-opacity="0"/></radialGradient>
      <radialGradient id="disc" cx=".62" cy=".48" r=".56"><stop stop-color="#9480fc" stop-opacity=".07"/><stop offset=".75" stop-color="#7364ed" stop-opacity=".14"/><stop offset=".94" stop-color="#937cff" stop-opacity=".4"/><stop offset="1" stop-color="#f7f2ff" stop-opacity=".85"/></radialGradient>
      <filter id="glow" x="-60%" y="-70%" width="220%" height="240%"><feGaussianBlur stdDeviation="9"/></filter>
    </defs><ellipse cx="409" cy="320" rx="375" ry="313" fill="url(#halo)"/>''']
    for i in range(110):
        x,y=60+(i*137)%680,65+(i*211)%505
        parts.append(f'<circle cx="{x}" cy="{y}" r="{.6+.35*(i%3)}" fill="#aaa0f9" opacity="{.12+.05*(i%9):.2f}"/>')
    parts.append('<g transform="translate(405 315) rotate(24)" fill="none">')
    for radius in (244,256):
        parts.append(f'<ellipse rx="{radius*.71:.2f}" ry="{radius}" stroke="#c1b6ff" stroke-opacity=".23" stroke-dasharray="2 7"/>')
    for i in range(100):
        a=tau*i/100
        k=269 if i%5==0 else 261
        parts.append(f'<path d="M{182*cos(a):.1f} {256*sin(a):.1f}L{.71*k*cos(a):.1f} {k*sin(a):.1f}" stroke="#b6aafa" opacity="{.65 if i%5==0 else .27}"/>')
    for x,r in [(44,185),(0,208),(-44,185)]:
        parts.append(f'<g transform="translate({x} 0)">')
        for d in range(0,21,2):
            parts.append(f'<ellipse cx="{10-d}" rx="{r*.645:.2f}" ry="{r}" fill="none" stroke="url(#glass)" stroke-opacity="{.94 if d in (0,20) else .26}" stroke-width="{2 if d in (0,20) else 1}"/>')
        parts.append(f'<ellipse cx="-10" rx="{r*.645:.2f}" ry="{r}" fill="url(#disc)" stroke="url(#glass)" stroke-width="2.5"/><ellipse cx="-10" rx="{r*.645-8:.2f}" ry="{r-10}" stroke="#e9eaff" stroke-opacity=".48"/></g>')
    parts.append('</g><g fill="none" stroke="url(#beam)">')
    for i in range(43):
        t=i/42
        path=f'M0 {365+185*t:.1f} C190 {285+244*t:.1f} 271 {358-70*t:.1f} 400 317 C518 {280+34*t:.1f} 630 {69+196*t:.1f} 800 {110+170*t:.1f}'
        parts.append(f'<path d="{path}" stroke-width="{1.6 if i%8==0 else .8}" opacity="{.95 if i%8==0 else .55}"/>')
        if i%8==0:
            parts.append(f'<path d="{path}" filter="url(#glow)" stroke-width="9" opacity=".65"/>')
    parts.append('''</g><ellipse cx="400" cy="317" rx="93" ry="66" fill="url(#halo)"/>
    <path d="M310 344 396 315 388 267 402 313 514 276 404 319 414 365 398 321Z" fill="#eeeaff"/>
    <ellipse cx="400" cy="317" rx="29" ry="12" fill="white" filter="url(#glow)"/>
    <circle cx="400" cy="317" r="7" fill="white"/></svg>''')
    return ''.join(parts)
