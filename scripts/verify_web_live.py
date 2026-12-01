"""独立临时Chrome上下文；不接触用户浏览器数据，不开启相机。"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]; EVIDENCE=ROOT/'out/dev-evidence'; EVIDENCE.mkdir(exist_ok=True,parents=True)
UI_EVIDENCE=EVIDENCE/'ui-refresh'; UI_EVIDENCE.mkdir(exist_ok=True)
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless=True,args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
 context=browser.new_context(viewport={'width':1280,'height':900},permissions=['camera','microphone'])
 page=context.new_page(); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto('http://127.0.0.1:8765',wait_until='networkidle')
 page.screenshot(path=str(UI_EVIDENCE/'talk-desktop.png'),full_page=True)
 page.set_viewport_size({'width':390,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), '上传首页手机横向溢出'
 page.screenshot(path=str(UI_EVIDENCE/'talk-mobile.png'),full_page=True)
 page.set_viewport_size({'width':1280,'height':900})
 for name,key in [('美颜与修补','image'),('摄像头实验','live')]:
  page.get_by_role('button',name=name,exact=True).click()
  assert page.locator('nav button[aria-pressed=true]').count()==1
  assert page.locator('nav button[aria-pressed=true]').get_attribute('data-tab')==key
  page.screenshot(path=str(UI_EVIDENCE/(key+'-desktop.png')),full_page=True)
 page.get_by_role('button',name='口播与字幕',exact=True).click()
 with page.expect_file_chooser() as chooser: page.locator('#upload .upload-zone').click()
 chooser.value.set_files(str(EVIDENCE/'speech.mp4'))
 assert page.locator('#videoName').inner_text()=='speech.mp4'
 page.locator('#portrait').select_option('not_applicable');page.locator('#music').select_option('not_applicable')
 page.locator('#rightsNote').fill('系统生成语音与纯色色卡，无真人、音乐')
 page.locator('#upload input[type=checkbox][required]').check();page.locator('#start').click()
 page.locator('#workspace').wait_for(state='visible',timeout=120000)
 assert page.locator('#words input').count()>10
 page.locator('#templatePreset').select_option('bright');page.locator('#captionMode').select_option('word')
 page.locator('#templateTitle').fill('讲清每个细节');page.locator('#templateBadge').fill('实物讲解');page.locator('#templateCta').fill('查看完整说明')
 page.locator('#bgmFile').set_input_files(str(EVIDENCE/'template-bgm.wav'))
 page.locator('#bgmRights').check();page.locator('#bgmNote').fill('本机生成正弦波，仅技术测试')
 page.locator('#render').click();page.locator('#output').wait_for(state='visible',timeout=120000)
 state=page.evaluate('fetch(`/jobs/${jobId}`).then(r=>r.json())')
 assert state['packaging_report']['config']['preset']=='bright' and state['packaging_report']['music_applied']
 assert state['packaging_report']['line_fallback_without_word_alignment']==0
 page.locator('#result').evaluate('(v)=>{v.currentTime=1;}');page.wait_for_timeout(300)
 for key in ['caption_text','av_sync','caption_dwell','claims']:page.locator('#review select[name='+key+']').select_option('pass')
 page.locator('#reviewNotes').fill('合成语音技术验收，人工真实内容另行检查')
 page.locator('#review button').click();page.locator('#download').wait_for(state='visible',timeout=20000)
 with page.expect_download() as download_info:page.locator('#download').click()
 download_info.value.save_as(str(EVIDENCE/'web-accepted.mp4'))
 page.screenshot(path=str(EVIDENCE/'web-workbench.png'),full_page=True)
 page.screenshot(path=str(UI_EVIDENCE/'talk-completed.png'),full_page=True)
 page.get_by_role('button',name='美颜与修补',exact=True).click()
 page.locator('#operation').select_option('temporal_denoise')
 assert page.locator('#noiseLabel').is_visible()
 page.locator('#operation').select_option('beauty')
 page.locator('#processFile').set_input_files(str(EVIDENCE/'astronaut.png'))
 page.locator('#processRights').check();page.locator('#processNote').fill('NASA公有领域样例技术验收')
 assert page.locator('#processForm').evaluate('(form)=>form.checkValidity()'),page.locator('#processForm :invalid').evaluate_all('(els)=>els.map(e=>e.id)')
 page.locator('#processForm button').click();page.locator('#processAcceptance').wait_for(state='visible',timeout=60000)
 page.locator('#processAcceptanceNote').fill('检查公开样例，背景与眼部细节保持，技术测试')
 page.locator('#acceptProcess').click();page.locator('#processDownload').wait_for(state='visible',timeout=10000)
 page.screenshot(path=str(EVIDENCE/'web-visual.png'),full_page=True)
 page.screenshot(path=str(UI_EVIDENCE/'image-completed.png'),full_page=True)
 page.set_viewport_size({'width':390,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), '手机页面横向溢出'
 page.screenshot(path=str(EVIDENCE/'web-mobile.png'),full_page=True)
 page.screenshot(path=str(UI_EVIDENCE/'image-mobile.png'),full_page=True)
 # 使用Chrome合成摄像头，不访问真实相机，验证处理预览/话筒轨录制链路。
 page.get_by_role('button',name='摄像头实验',exact=True).click()
 page.locator('#liveStart').click();page.wait_for_function("document.querySelector('#liveStatus').textContent.includes('ms')",timeout=30000)
 page.screenshot(path=str(UI_EVIDENCE/'live-mobile.png'),full_page=True)
 page.locator('#recordLive').click();page.wait_for_timeout(2200);page.locator('#recordLive').click()
 page.locator('#liveRecording').wait_for(state='visible',timeout=10000)
 with page.expect_download() as live_download:page.locator('#liveRecording').click()
 live_download.value.save_as(str(EVIDENCE/'camera-simulated.webm'))
 page.locator('#liveStop').click()
 assert not errors,errors
 report={'upload_asr_words':True,'burned_video_downloaded':True,'template_and_bgm_exported':True,'word_highlight_real_timing':True,'temporal_ui_available':True,'visual_before_after_review':True,'mobile_overflow':False,'browser_errors':errors,'synthetic_camera_preview_recorded':True,'real_camera_tested':False}
 (EVIDENCE/'web-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False))
 (UI_EVIDENCE/'report.json').write_text(json.dumps({**report,'tab_selection':True,'upload_zone_file_picker':True,'mobile_upload_overflow':False},ensure_ascii=False,indent=2))
 browser.close()
