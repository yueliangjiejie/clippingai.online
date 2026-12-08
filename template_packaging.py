"""共享FFmpeg包装：标题/角标/逐词字幕/片尾/切点淡化/配乐压低，预览即导出。"""
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

VERSION = 'shared-packaging-v1'
PRESETS = {
    'clear': {'name':'清晰讲解','accent':'5B6CF0','font_color':'FFFFFF','font_size':40,'margin_v':70,'transition':'cut'},
    'bright': {'name':'轻快种草','accent':'F29A38','font_color':'FFFFFF','font_size':44,'margin_v':84,'transition':'fade'},
    'vlog': {'name':'生活记录','accent':'4F897B','font_color':'FFFFFF','font_size':36,'margin_v':64,'transition':'fade'}
}

# Platform UI covers the edges of a 9:16 frame, so text that looks fine in a
# player can vanish in the app. Measured against the strictest of TikTok / Reels
# / Shorts at 1080x1920 (2026): the top tabs take ~15%, the caption and audio
# block ~35% at the bottom, the action column ~17% on the right. Every style row
# below is positioned inside that box, and line_budget() sizes text to fit it.
SAFE_TOP = 0.15
SAFE_BOTTOM = 0.35
SAFE_LEFT = 0.056
SAFE_RIGHT = 0.167


def em_len(text):
    """Approximate rendered width of `text` in em units.

    A character-count limit silently overflows on Chinese: a CJK glyph is one
    full em while Latin averages about half, so 18 characters is 18em in
    Mandarin and only ~10em in English. Budgeting in em keeps one line inside
    the frame for both. Latin is deliberately over-estimated (0.6) so a line
    wraps slightly early instead of being clipped at the edge.
    """
    total = 0.0
    for char in str(text):
        if char.isspace():
            total += 0.3
        elif ord(char) > 0x2E7F:
            total += 1.0
        else:
            total += 0.6
    return total


def font_size(preset, width, height):
    """The pixel size write_ass() renders with, so budgets match the output."""
    return max(10, round(PRESETS[preset]['font_size'] * min(width, height) / 720))


def safe_margins(width):
    """Left/right margins that keep a centred line clear of the action column."""
    return round(width * SAFE_LEFT), round(width * SAFE_RIGHT)


def line_budget(width, height, preset='clear', scale=1.0):
    """How many em fit on one line inside the platform safe area."""
    left, right = safe_margins(width)
    return max(4.0, (width - left - right) / (font_size(preset, width, height) * scale))


class CaptionWord(BaseModel):
    model_config = ConfigDict(extra='forbid',allow_inf_nan=False)
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    text: str = Field(min_length=1,max_length=100)


class Caption(CaptionWord):
    words: list[CaptionWord] = Field(default_factory=list,max_length=100)


class Packaging(BaseModel):
    model_config = ConfigDict(extra='forbid',allow_inf_nan=False,str_strip_whitespace=True)
    preset: Literal['clear','bright','vlog'] = 'clear'
    title: str = Field(default='',max_length=40)
    badge: str = Field(default='',max_length=12)
    cta: str = Field(default='',max_length=30)
    caption_mode: Literal['off','line','word'] = 'off'
    keywords: list[Annotated[str,Field(min_length=1,max_length=24)]] = Field(default_factory=list,max_length=10)
    # 批次可从已上传视频取有权使用的音乐音轨；单视频使用独立上传的配乐。
    music_material_id: str | None = Field(default=None,max_length=100)
    music_gain: float = Field(default=.12,ge=0,le=.35)


def template_catalog():
    return {'version':VERSION,'presets':[{'id':key,**value} for key,value in PRESETS.items()],
            'caption_precision':'word（仅真实词级时间）或line；没有字级强制对齐，不伪造字级时间',
            'music':'可选用户授权音轨；没有选择就不添加', 'transition':'切点前后淡化，时长不变'}


def validate_captions(captions,duration):
    previous = 0
    for cue in captions:
        if not 0 <= cue['start'] < cue['end'] <= duration+.001 or cue['start'] < previous-.001:
            raise ValueError('字幕须有单调且位于成片内的时间区间')
        previous = cue['end']
        if cue.get('words') and ''.join(w['text'] for w in cue['words']).strip()!=cue['text'].strip():
            raise ValueError('本行文字与逐词文字不一致，请同步纠正')
        word_end = cue['start']
        for word in cue.get('words',[]):
            if not cue['start'] <= word['start'] < word['end'] <= cue['end']+.001 or word['start'] < word_end-.001:
                raise ValueError('逐词时间须单调并落在本行内')
            word_end = word['end']


def remapped_captions(transcript,cuts,duration):
    from scripts.cut import keep_segments
    result,target = [],0
    for start,end in keep_segments(duration,cuts):
        row = None
        for segment in transcript['segments']:
            for unit in segment.get('words') or [segment]:
                if unit['start'] < start or unit['end'] > end or unit['end'] <= unit['start']:
                    continue
                word = {'start':target+unit['start']-start,'end':target+unit['end']-start,'text':unit['text']}
                if row and len(row['text']+word['text']) <= 18 and word['start']-row['end'] < .5 and not row['text'].endswith(tuple('。！？!?')):
                    row['text'] += word['text']; row['end'] = word['end']
                    if segment.get('words'): row['words'].append(word)
                else:
                    if row: result.append(row)
                    row = {**word,'words':[word] if segment.get('words') else []}
        if row: result.append(row)
        target += end-start
    return result


def ass_time(seconds):
    cs = round(seconds*100)
    hours,cs = divmod(cs,360000); minutes,cs = divmod(cs,6000); seconds,cs = divmod(cs,100)
    return f'{hours}:{minutes:02}:{seconds:02}.{cs:02}'


def literal(text):
    # 用户文本不能注入ASS样式或时间指令。
    return text.replace('\\','＼').replace('{','｛').replace('}','｝').replace('\r','').replace('\n',r'\N')


def color(rgb): return '&H00'+rgb[4:6]+rgb[2:4]+rgb[0:2]


def write_ass(path,config,captions,width,height,duration):
    preset = PRESETS[config.preset]
    scale = min(width,height)/720
    font = os.environ.get('AI_CUT_FONT_NAME','Heiti SC' if sys.platform=='darwin' else 'Noto Sans CJK SC')
    size = max(10,round(preset['font_size']*scale)); accent = color(preset['accent'])
    left, right = safe_margins(width)
    # The preset's own margin_v is kept as the offset above the safe area, so the
    # three presets still sit at slightly different heights without leaving it.
    top = round(height * SAFE_TOP)
    caption_v = round(height * SAFE_BOTTOM) + round(preset['margin_v'] * scale)
    # The badge sits at the top of the safe area, so the title starts below it;
    # both share that band and a full-width title would otherwise cover the badge.
    badge_size = max(9, round(size * .65))
    badge_h = round(badge_size * 1.2) + round(5 * scale) * 2
    title_v = top + badge_h + round(12 * scale)
    header = f'''[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,{font},{size},&H00FFFFFF,&H00FFFFFF,&H00202020,&H90000000,-1,0,0,0,100,100,0,0,1,{max(1,round(2*scale))},0,2,{left},{right},{caption_v},1
Style: Title,{font},{round(size*1.25)},&H00FFFFFF,&H00FFFFFF,{accent},{accent},-1,0,0,0,100,100,0,0,3,{max(2,round(6*scale))},0,8,{left},{right},{title_v},1
Style: Badge,{font},{max(9,round(size*.65))},&H00FFFFFF,&H00FFFFFF,{accent},{accent},0,0,0,0,100,100,0,0,3,5,0,7,{left},24,{top},1
Style: CTA,{font},{size},&H00FFFFFF,&H00FFFFFF,{accent},{accent},-1,0,0,0,100,100,0,0,3,8,0,8,{left},{right},{round(height*.33)},1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
'''
    events = []
    def add(start,end,style,text,layer=0):
        if end-start >= .01:
            events.append(f'Dialogue: {layer},{ass_time(start)},{ass_time(end)},{style},,0,0,0,,{text}\n')
    if config.title:
        add(0,min(3,duration),'Title',r'{\fad(120,180)}'+literal(config.title))
    if config.badge:
        add(0,duration,'Badge',literal(config.badge))
    if config.cta:
        add(max(0,duration-2),duration,'CTA',r'{\fad(160,0)}'+literal(config.cta))
    unaligned = 0
    if config.caption_mode != 'off':
        for cue in captions:
            text = literal(cue['text'])
            if config.keywords:
                pattern = '('+'|'.join(re.escape(k) for k in sorted(set(config.keywords),key=len,reverse=True))+')'
                text = ''.join(r'{\c'+accent+'&}'+literal(part)+r'{\c&HFFFFFF&}' if part in config.keywords else literal(part)
                               for part in re.split(pattern,cue['text']))
            add(cue['start'],cue['end'],'Caption',text)
            if config.caption_mode == 'word':
                if not cue.get('words'):
                    unaligned += 1
                for index,word in enumerate(cue.get('words',[])):
                    parts = [r'{\c'+accent+'&}'+literal(w['text'])+r'{\c&HFFFFFF&}' if i==index else literal(w['text']) for i,w in enumerate(cue['words'])]
                    add(word['start'],word['end'],'Caption',''.join(parts),1)
    path.write_text(header+''.join(events),encoding='utf-8')
    return unaligned


def apply_packaging(source,output,config,captions,boundaries,info,ffmpeg,run,music=None):
    validate_captions(captions,info['duration'])
    if config.caption_mode != 'off' and not captions:
        raise ValueError('已选择字幕包装，但没有真实识别或人工提供的字幕')
    if music and not Path(music).exists():
        raise ValueError('配乐素材不存在')
    ass = output.with_suffix('.ass')
    missing_words = write_ass(ass,config,captions,info['width'],info['height'],info['duration'])
    escaped = str(ass.resolve()).replace('\\','\\\\').replace(':','\\:').replace("'","\\'")
    fonts = os.environ.get('AI_CUT_FONTS_DIR','/System/Library/Fonts' if sys.platform=='darwin' else '')
    escaped_fonts = fonts.replace('\\','\\\\').replace(':','\\:').replace("'","\\'")
    vf = f"subtitles='{escaped}'"+(f":fontsdir='{escaped_fonts}'" if fonts else '')
    # 淡化不缩短时间轴，字幕/口播时间不会因转场额外偏移。
    if PRESETS[config.preset]['transition']=='fade':
        for boundary in boundaries:
            d = min(.12,boundary/2,(info['duration']-boundary)/2)
            if d >= .02:
                vf += (f",fade=t=out:st={boundary-d}:d={d}:enable='between(t,{boundary-d},{boundary})'"
                       f",fade=t=in:st={boundary}:d={d}:enable='between(t,{boundary},{boundary+d})'")
    command = [ffmpeg,'-v','error','-y','-i',str(source)]
    if music:
        command += ['-stream_loop','-1','-i',str(music)]
        graph = (f'[0:a]asplit=2[voice][control];[1:a]aresample=48000,volume={config.music_gain}[music];'
                 '[music][control]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=250[duck];'
                 '[voice][duck]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=false[a]')
        command += ['-filter_complex',graph,'-map','0:v:0','-map','[a]']
    else:
        command += ['-map','0:v:0','-map','0:a?']
    command += ['-vf',vf,'-t',str(info['duration']),'-c:v','libx264','-preset','veryfast','-crf','20',
                '-c:a','aac','-movflags','+faststart',str(output)]
    run(command)
    with Path(source).open('rb') as file:
        source_hash = hashlib.file_digest(file,'sha256').hexdigest()
    manifest = {'version':VERSION,'config':config.model_dump(),'resolved_style':PRESETS[config.preset],
                'config_sha256':hashlib.sha256(config.model_dump_json().encode()).hexdigest(),
                'captions':len(captions),'caption_mode':config.caption_mode,'line_fallback_without_word_alignment':missing_words,
                'music_applied':bool(music),'music_ducking':bool(music),'cut_boundaries':boundaries,
                'source_sha256':source_hash,
                'limits':'词级高亮只使用已有真实词时间；人工整行字幕降为整行显示。配乐不代表授权自动核实。'}
    output.with_suffix('.template.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
    return manifest
