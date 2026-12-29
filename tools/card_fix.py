"""Changes one thing in a finished card picture with Qwen Image Edit 2511 (drawing ComfyUI, port 8188).

  D:\\LTX\\python_embeded\\python.exe tools/card_fix.py <picture.png> <out name> --change "what to change" [--seeds 1,2]
"""
import argparse, json, sys, time, urllib.parse
from pathlib import Path

from PIL import Image, ImageOps

sys.path.insert(0, str(Path(__file__).resolve().parent))   # the embedded Python does not add it itself
import card_art as art

p = argparse.ArgumentParser()
p.add_argument('picture', type=Path)
p.add_argument('name')
p.add_argument('--change', required=True)
p.add_argument('--seeds', default='1')
a = p.parse_args()
n = lambda kind, **inputs: {'class_type': kind, 'inputs': inputs}
ref = art.upload(a.picture)
jobs = []
for seed in map(int, a.seeds.split(',')):
    g = {
        'unet': n('UNETLoader', unet_name='Qwen-Image-Edit-2511-FP8_e4m3fn.safetensors', weight_dtype='default'),
        'fast': n('LoraLoaderModelOnly', model=['unet', 0], lora_name='Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors', strength_model=1),
        'shift': n('ModelSamplingAuraFlow', model=['fast', 0], shift=3.1),
        'clip': n('CLIPLoader', clip_name='qwen_2.5_vl_7b_fp8_scaled.safetensors', type='qwen_image', device='default'),
        'vae': n('VAELoader', vae_name='qwen_image_vae.safetensors'),
        'ref': n('LoadImage', image=ref),
        'pos': n('TextEncodeQwenImageEditPlus', clip=['clip', 0], vae=['vae', 0], image1=['ref', 0], prompt=a.change),
        'posref': n('FluxKontextMultiReferenceLatentMethod', conditioning=['pos', 0], reference_latents_method='index_timestep_zero'),
        'neg': n('ConditioningZeroOut', conditioning=['posref', 0]),
        'src': n('VAEEncode', pixels=['ref', 0], vae=['vae', 0]),
        'ks': n('KSampler', model=['shift', 0], positive=['posref', 0], negative=['neg', 0], latent_image=['src', 0], seed=seed,
                steps=4, cfg=1, sampler_name='euler', scheduler='simple', denoise=1),
        'dec': n('VAEDecode', samples=['ks', 0], vae=['vae', 0]),
        'save': n('SaveImage', images=['dec', 0], filename_prefix=f'cardgame_art/{a.name}'),
    }
    jobs.append((seed, json.loads(art.call('/prompt', json.dumps({'prompt': g}).encode()))['prompt_id']))
for seed, job in jobs:
    while not (done := json.loads(art.call('/history/' + job)).get(job)):
        time.sleep(1.5)
    images = done['outputs'].get('save', {}).get('images')
    if not images:
        sys.exit('failed ' + json.dumps(done['status'])[-900:])
    i = images[0]
    out = art.WORK / f'{a.name}_s{seed}.png'
    out.write_bytes(art.call('/view?' + urllib.parse.urlencode({'filename': i['filename'], 'subfolder': i['subfolder'], 'type': i['type']})))
    ImageOps.fit(Image.open(out).convert('RGB'), art.CARD, Image.LANCZOS).save(out.with_name(out.stem + '_card.png'))
    print('saved', out)
