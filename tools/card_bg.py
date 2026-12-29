"""Repaints only the background of a card picture; the main character stays pixel for pixel the same (drawing ComfyUI, port 8188).

  D:\\LTX\\python_embeded\\python.exe tools/card_bg.py <picture.png> <out name> --scene "what is behind" [--seeds 1,2] [--style 0.9]
"""
import argparse, json, sys, time, urllib.parse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))   # the embedded Python does not add it itself
import card_art as art

p = argparse.ArgumentParser()
p.add_argument('picture', type=Path)
p.add_argument('name')
p.add_argument('--scene', required=True)
p.add_argument('--seeds', default='1')
p.add_argument('--style', type=float, default=0.9)
p.add_argument('--denoise', type=float, default=1)
p.add_argument('--area', help='repaint only inside this outline instead of the whole background: "x,y x,y x,y ..."')
a = p.parse_args()
n = lambda kind, **inputs: {'class_type': kind, 'inputs': inputs}
ref = art.upload(a.picture)
if a.area:   # white = keep, black = repaint
    keep = Image.new('L', Image.open(a.picture).size, 255)
    ImageDraw.Draw(keep).polygon([tuple(map(int, c.split(','))) for c in a.area.split()], fill=0)
    keep_file = art.WORK / f'{a.name}_keep.png'
    keep.filter(ImageFilter.GaussianBlur(4)).convert('RGB').save(keep_file)
    keep_ref = art.upload(keep_file)
jobs = []
for seed in map(int, a.seeds.split(',')):
    g = {
        'unet': n('UNETLoader', unet_name='krea2_turbo_mxfp8.safetensors', weight_dtype='default'),
        'clip': n('CLIPLoader', clip_name='qwen3vl_4b_fp8_scaled.safetensors', type='krea2', device='default'),
        'vae': n('VAELoader', vae_name='qwen_image_vae.safetensors'),
        'inpaint': n('LoraLoaderModelOnly', model=['unet', 0], lora_name='INPAINTKREA-V1.safetensors', strength_model=1),
        'style': n('LoraLoaderModelOnly', model=['inpaint', 0], lora_name=art.STYLE_LORA, strength_model=a.style),
        'ref': n('LoadImage', image=ref),
        'cutter': n('LoadBackgroundRemovalModel', bg_removal_name='birefnet.safetensors'),
        'who': n('RemoveBackground', bg_removal_model=['cutter', 0], image=['ref', 0]),
        'behind': n('InvertMask', mask=['who', 0]),
        'src': n('VAEEncode', pixels=['ref', 0], vae=['vae', 0]),
        'masked': n('SetLatentNoiseMask', samples=['src', 0], mask=['behind', 0]),
        'pos': n('CLIPTextEncode', clip=['clip', 0], text=a.scene),
        'neg': n('CLIPTextEncode', clip=['clip', 0], text=''),
        'ks': n('KSampler', model=['style', 0], positive=['pos', 0], negative=['neg', 0], latent_image=['masked', 0], seed=seed,
                steps=10, cfg=1, sampler_name='euler', scheduler='simple', denoise=a.denoise),
        'dec': n('VAEDecode', samples=['ks', 0], vae=['vae', 0]),
        'join': n('ImageCompositeMasked', destination=['dec', 0], source=['ref', 0], x=0, y=0, resize_source=False, mask=['who', 0]),
        'save': n('SaveImage', images=['join', 0], filename_prefix=f'cardgame_art/{a.name}'),
        'maskpic': n('MaskToImage', mask=['who', 0]),
        'savemask': n('SaveImage', images=['maskpic', 0], filename_prefix=f'cardgame_art/{a.name}_mask'),
    }
    if a.area:
        del g['cutter']
        g['who'] = n('LoadImageMask', image=keep_ref, channel='red')
    jobs.append((seed, json.loads(art.call('/prompt', json.dumps({'prompt': g}).encode()))['prompt_id']))
for seed, job in jobs:
    while not (done := json.loads(art.call('/history/' + job)).get(job)):
        time.sleep(1.5)
    for node, end in (('save', ''), ('savemask', '_mask')):
        images = done['outputs'].get(node, {}).get('images')
        if not images:
            sys.exit('failed ' + json.dumps(done['status'])[-900:])
        i = images[0]
        out = art.WORK / f'{a.name}_s{seed}{end}.png'
        out.write_bytes(art.call('/view?' + urllib.parse.urlencode({'filename': i['filename'], 'subfolder': i['subfolder'], 'type': i['type']})))
        if node == 'save':
            ImageOps.fit(Image.open(out).convert('RGB'), art.CARD, Image.LANCZOS).save(out.with_name(out.stem + '_card.png'))
            print('saved', out)
