# Turns the Windows version's icons and logo into Android pictures. Needs: cairosvg
import json,os,re,cairosvg
H=os.path.dirname(os.path.abspath(__file__)); R=H+'/app/src/main/res'; t=open(H+'/../windows/ui/icons.js').read(); ic=json.loads(t[t.index('{'):t.rindex('}')+1])
for n in 'play pause next prev back10 fwd10 subs audio picture magnet gear folder drive clock up check down film link trash plus minus refresh wand info monitor video timer ear star home right phone alert'.split():
    p=ic.get(n) or {'phone':'<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>'}[n]
    cairosvg.svg2png(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">{p}</svg>'.encode(),write_to=f'{R}/drawable-nodpi/i_{n}.png',output_width=72,output_height=72)
svg=open(H+'/../windows/ui/icon.svg').read(); os.makedirs(R+'/mipmap-nodpi',exist_ok=True); cairosvg.svg2png(svg.encode(),write_to=R+'/mipmap-nodpi/ic_launcher.png',output_width=256,output_height=256)
inner=re.search(r'<svg[^>]*>(.*)</svg>',svg,re.S)[1].replace('rx="56"','')
cairosvg.svg2png(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#000"/><g transform="translate(40 62) scale(.92)">{inner}</g></svg>'.encode(),write_to='/tmp/banner0.png',output_width=640,output_height=360)
from PIL import Image,ImageDraw,ImageFont
b=Image.open('/tmp/banner0.png').convert('RGB'); d=ImageDraw.Draw(b); d.text((292,146),'Penumbra',font=ImageFont.truetype(R+'/font/archivo_wide.ttf',62),fill='#ffffff'); b.save(R+'/drawable-nodpi/banner.png')
