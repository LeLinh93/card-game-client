"""Draws card pictures with Krea2 on the local drawing ComfyUI (D:\\LTX, port 8188).

  D:\\LTX\\python_embeded\\python.exe tools/card_art.py <name> --faction meria --scene "what the card shows"
      [--ref sketch.png]     sketch or reference to follow; without it the picture comes from words only
      [--char]               --ref is a portrait: keep the character only, with a free pose and composition
      [--edit]               --scene is an instruction for changing the --ref picture, used word for word
      [--seeds 1,2,3,4] [--style 0.9 | --paint howe:0.7] [--ink 0.3] [--keep 0.7] [--boost 4] [--size 1424x1296] [--draw]

Without --draw it only prints the job and draws nothing. Each picture is also saved as
<...>_card.png at the card size, 1076x975. Candidates go to WORK/<name>_<ref|text>_s<seed>.png, never to the live cards.
WORK is the CARD_ART_WORK environment variable, or tools/_card_art (not in git).

The settings with a sketch are the ones of the user's own "Sketch_to_img_KREA2" workflow (KREA PSEUDO EDIT group), with
the style LoRA at the user's 0.9. The faction texts come from E:\\Workspace\\AI rules\\ART-card-faction-design.md.
"""
import argparse, json, os, sys, time, urllib.error, urllib.parse, urllib.request, uuid
from pathlib import Path

from PIL import Image, ImageOps

HERE = Path(__file__).resolve().parent
WORK = Path(os.environ.get('CARD_ART_WORK', HERE / '_card_art'))
API = 'http://127.0.0.1:8188'
CARD = (1076, 975)   # the user's standard card picture size; drawn larger, then shrunk to this
STYLE_LORA = 'Krea2Al3riiaVStyle.safetensors'
# --paint: the painting style, or a mix of them: name -> LoRA file, trigger words
PAINT = {
    'al3': (STYLE_LORA, 'Al3riiaV style'),
    'howe': ('howe_v2.safetensors', 'painting style of john howe'),
    'guweiz': ('GUWEIZ style.safetensors', '@guweiz, digital illustration'),
}
INK_LORA = 'Katsuya_Terada_Krea2.safetensors'
EDIT_LORA = 'krea2_identity_edit_v1_2.safetensors'

FACTION = {
    'meria': "The world is the Merian Empire: humans of a Napoleonic-era empire with a touch of fantasy. Navy blue, gold and white, "
             "polished steel. "
             "Any emblem is a golden sun with a calm human face on navy blue. Any magic is warm golden sunlight.",
    # No kingdom: each card's own description gives its colours
    'neutral': "An old, wild fantasy world.",
    'medives': "The world is Medives, the great and ancient seat of all magic, epic, serious and majestic. Mainly white, with accents of deep emerald green and gold. Any magic is brilliant white-gold light.",
    # Mercenaries from everywhere: each member's own description gives the colours
    'teatime': "An old fantasy world of the Napoleonic era, natural and lived-in.",
    'blutstein': "The world is the vampire realm: crimson velvet, black steel and silver, black gothic stonework, night and mist.",
    'stonehelm': "The world is the dwarven mountain realm: snowy peaks, dark iron, brass and copper, granite halls and the orange glow of forges, clockwork and black powder.",
    # Only colours, place and magic: naming armour or people here adds a crowd in winged helmets to every picture
    'aetheria': "The world is Aetheria: an ancient high-elf kingdom, high fantasy. Crimson, ivory white, gold and silver, white marble. "
                "Any magic is pale-blue starlight.",
}
LOOK = "Al3riiaV style. Finished fantasy card game illustration, painterly, smooth shading, light from the upper left. No text, no frame, no border, no signature."


INK_LOOK = ("Al3riiaV style and katsuyak2style. The main character has dynamic, highly detailed pen-and-ink linework with expressive brush "
            "strokes and intricate cross-hatching, mixed with rich painterly colour. The ink is only on the character: the whole background, "
            "sky, clouds, smoke, landscape and buildings are a clean, smooth, soft painterly style with no ink lines, no hatching and no "
            "specks. Light from the upper left. No text, no frame, no border, no signature.")


def prompt(faction, scene, ref, ink, char):
    scene = scene.strip().rstrip('.') + '.'
    if char:
        return (f"Show the same person as in the picture, with the same face, hair and headwear, in a completely new picture with a new pose, "
                f"a new camera angle and a new full scene: {scene} {FACTION[faction]} {INK_LOOK if ink else LOOK}")
    if ref:
        if ink:
            return (f"Redraw this image as a finished, polished fantasy card illustration in Al3riiaV style and katsuyak2style: {scene} "
                    f"Preserve the picture's composition, pose and framing. {INK_LOOK}")
        return (f"Redraw this image as a finished, polished fantasy card illustration in Al3riiaV style: {scene} "
                f"Keep the picture's composition, poses and framing. No sketch lines, no pencil strokes. {FACTION[faction]} {LOOK}")
    return f"{scene} {FACTION[faction]} {INK_LOOK if ink else LOOK}"


def graph(text, ref, seed, a, paint):
    w, h = map(int, a.size.split('x'))
    n = lambda kind, **inputs: {'class_type': kind, 'inputs': inputs}
    g = {
        'unet': n('UNETLoader', unet_name='krea2_turbo_mxfp8.safetensors', weight_dtype='default'),
        'clip': n('CLIPLoader', clip_name='qwen3vl_4b_fp8_scaled.safetensors', type='krea2', device='default'),
        'vae': n('VAELoader', vae_name='qwen_image_vae.safetensors'),
        'style': n('LoraLoaderModelOnly', model=['unet', 0], lora_name=PAINT[paint[0][0]][0], strength_model=paint[0][1]),
        'empty': n('EmptySD3LatentImage', width=w, height=h, batch_size=1),
        'dec': n('VAEDecode', samples=['ks', 0], vae=['vae', 0]),
        'save': n('SaveImage', images=['dec', 0], filename_prefix=f'cardgame_art/{a.name}'),
    }
    model = 'style'
    for name, strength in paint[1:]:
        g[name] = n('LoraLoaderModelOnly', model=[model, 0], lora_name=PAINT[name][0], strength_model=strength)
        model = name
    if a.ink:
        g['ink'] = n('LoraLoaderModelOnly', model=[model, 0], lora_name=INK_LORA, strength_model=a.ink)
        model = 'ink'
    if ref:
        encode = lambda t: n('Krea2EditGroundedEncode', clip=['clip', 0], prompt=t, image=['ref', 0], grounding_px=1024, system_prompt='')
        g['ref'] = n('LoadImage', image=ref)
        g['src'] = n('VAEEncode', pixels=['ref', 0], vae=['vae', 0])
        g['edit'] = n('LoraLoaderModelOnly', model=['unet', 0], lora_name=EDIT_LORA, strength_model=a.keep)
        g['style']['inputs']['model'] = ['edit', 0]
        g['patch'] = n('Krea2EditModelPatch', model=[model, 0], source_latent=['src', 0], vae=['vae', 0], source_image=['ref', 0],
                       ref_boost=a.boost, ref_boost_a=1, fit_mode='fit')
        g['pos'], g['neg'], model = encode(text), encode(''), 'patch'
    else:
        g['pos'] = n('CLIPTextEncode', clip=['clip', 0], text=text)
        g['neg'] = n('CLIPTextEncode', clip=['clip', 0], text='')
    g['ks'] = n('KSampler', model=[model, 0], positive=['pos', 0], negative=['neg', 0], latent_image=['empty', 0], seed=seed,
                steps=8 if ref else 10, cfg=1, sampler_name='euler', scheduler='simple', denoise=1)
    return g


def call(path, data=None, kind='application/json'):
    with urllib.request.urlopen(urllib.request.Request(API + path, data, {'Content-Type': kind} if data else {}), timeout=60) as r:
        return r.read()


def upload(path):
    mark, name = uuid.uuid4().hex, 'cardgame_' + path.name
    body = (f'--{mark}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n'
            f'--{mark}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n'
            ).encode() + path.read_bytes() + f'\r\n--{mark}--\r\n'.encode()
    return json.loads(call('/upload/image', body, f'multipart/form-data; boundary={mark}'))['name']


def main():
    p = argparse.ArgumentParser()
    p.add_argument('name')
    p.add_argument('--faction', required=True, choices=FACTION)
    p.add_argument('--scene', required=True)
    p.add_argument('--ref', type=Path)
    p.add_argument('--edit', action='store_true', help='--scene is the whole instruction for changing the --ref picture')
    p.add_argument('--char', action='store_true', help='--ref only shows who it is; pose and composition are free (use --boost 1)')
    p.add_argument('--seeds', default='1,2,3,4')
    p.add_argument('--style', type=float, default=0.9)
    p.add_argument('--paint', help='painting style instead of Al3riiaV, such as howe:0.7 or howe:0.5,guweiz:0.5')
    p.add_argument('--ink', type=float, default=0, help='pen-and-ink style LoRA mixed in, 0 = off')
    p.add_argument('--keep', type=float, default=0.7, help='identity-edit LoRA strength, only with --ref')
    p.add_argument('--boost', type=float, default=4, help='how strongly the sketch is followed, only with --ref')
    p.add_argument('--size', default='1424x1296')
    p.add_argument('--indoor', action='store_true', help='no sky or clouds in the style words, which open up indoor scenes')
    p.add_argument('--draw', action='store_true', help='really draw; without it the job is only printed')
    a = p.parse_args()
    if a.ref and not a.ref.is_file():
        sys.exit(f'no such picture: {a.ref}')
    paint = [(n, float(w)) for n, w in (x.split(':') for x in a.paint.split(','))] if a.paint else [('al3', a.style)]
    words = ' and '.join(PAINT[n][1] for n, _ in paint)
    text, seeds = prompt(a.faction, a.scene, a.ref, a.ink, a.char).replace('Al3riiaV style', words) if not a.edit else a.scene, [int(s) for s in a.seeds.split(',')]
    if a.indoor:
        text = text.replace('the whole background, sky, clouds, smoke, landscape and buildings are', 'the background walls, furniture and air are')
    if not a.draw:
        print(json.dumps(graph(text, a.ref and 'cardgame_' + a.ref.name, seeds[0], a, paint), indent=1))
        return
    try:
        queue = json.loads(call('/queue'))
    except urllib.error.URLError:
        sys.exit('the drawing ComfyUI (port 8188) is not running')
    if queue['queue_running'] or queue['queue_pending']:
        print('other jobs are in the queue; these wait behind them')
    ref = upload(a.ref) if a.ref else None
    jobs = [(s, json.loads(call('/prompt', json.dumps({'prompt': graph(text, ref, s, a, paint)}).encode()))['prompt_id']) for s in seeds]
    WORK.mkdir(parents=True, exist_ok=True)
    for seed, job in jobs:
        while not (done := json.loads(call('/history/' + job)).get(job)):
            time.sleep(1.5)
        images = done['outputs'].get('save', {}).get('images')
        if not images:
            print('failed', a.name, seed, json.dumps(done['status'])[-700:])
            continue
        i = images[0]
        out = WORK / f"{a.name}_{'edit' if a.edit else 'char' if a.char else 'ref' if ref else 'text'}_s{seed}.png"
        out.write_bytes(call('/view?' + urllib.parse.urlencode({'filename': i['filename'], 'subfolder': i['subfolder'], 'type': i['type']})))
        ImageOps.fit(Image.open(out).convert('RGB'), CARD, Image.LANCZOS).save(out.with_name(out.stem + '_card.png'))
        print('saved', out)


if __name__ == '__main__':
    main()
