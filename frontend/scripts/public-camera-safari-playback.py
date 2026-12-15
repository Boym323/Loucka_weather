#!/usr/bin/env python3
"""Read-only, bounded actual Safari WebDriver check of one completed public DEV MP4.
No screenshots, media artifacts, credentials, or source changes.
"""
import json
import re
import sys
import time
import urllib.request

ORIGIN = "https://dev.pocasi-loucka.eu"
DRIVER = "http://127.0.0.1:4445"
SESSION = None

def request(url, method="GET", data=None, timeout=30):
    body = None if data is None else json.dumps(data).encode()
    req = urllib.request.Request(url, data=body, method=method, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return json.load(response)

def deployed():
    commit = request(ORIGIN + "/deployment.json?verify=" + str(time.time_ns()), timeout=10).get("commit")
    assert isinstance(commit, str) and re.fullmatch(r"[a-f0-9]{40}", commit), "Invalid DEV revision"
    return commit

def call(path, data=None, method=None):
    return request(DRIVER + "/session/" + SESSION + path, method or ("GET" if data is None else "POST"), data).get("value")

def execute(script, *args):
    return call("/execute/sync", {"script": script, "args": list(args)})

def wait_for(check, seconds, message):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(.25)
    raise AssertionError(message)

def main():
    global SESSION
    before = deployed()
    response = request(DRIVER + "/session", "POST", {"capabilities": {"alwaysMatch": {"browserName": "safari"}}})
    value = response["value"]
    SESSION = value["sessionId"]
    caps = value["capabilities"]
    assert caps.get("browserName", "").lower() == "safari", "Not actual Safari"
    call("/timeouts", {"pageLoad": 30000, "script": 20000, "implicit": 0})
    call("/url", {"url": ORIGIN + "/kamera/"})
    wait_for(lambda: execute("""
      return [...document.querySelectorAll('[data-archive-video] option')].some(o =>
       o.textContent.includes('dokončený') && /^\\/api\\/v1\\/camera\\/timelapse\\/\\d{4}-\\d{2}-\\d{2}\\.mp4$/.test(o.value));
    """), 20, "No completed video")
    assert execute("""const v=document.querySelector('[data-archive-player]');return !!v && !!v.canPlayType('video/mp4; codecs="avc1.42E01E"');"""), "Safari does not advertise H.264"
    execute("""
      const select=document.querySelector('[data-archive-video]');
      select.value=[...select.options].find(o=>o.textContent.includes('dokončený') &&
       /^\\/api\\/v1\\/camera\\/timelapse\\/\\d{4}-\\d{2}-\\d{2}\\.mp4$/.test(o.value)).value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
      const v=document.querySelector('[data-archive-player]');
      v.muted=true;
      const button=document.createElement('button');button.id='webdriver-playback';
      button.textContent='Playback test';button.style.position='fixed';button.style.top='12px';
      button.style.left='12px';button.style.zIndex='2147483647';
      button.onclick=()=>v.play().catch(()=>{button.dataset.failed='true'});
      document.body.appendChild(button);
    """)
    element = call("/element", {"using": "css selector", "value": "#webdriver-playback"})
    element_id = element["element-6066-11e4-a52e-4f735466cecf"]
    call("/element/" + element_id + "/click", {})
    decoded = wait_for(lambda: execute("""
      const v=document.querySelector('[data-archive-player]');
      const frames=v.getVideoPlaybackQuality?.().totalVideoFrames ?? v.webkitDecodedFrameCount ?? 0;
      if(v.error || v.readyState<2 || v.currentTime<=.05 || !v.videoWidth || !v.videoHeight || frames<=0) return null;
      v.pause();
      return {duration:v.duration,width:v.videoWidth,height:v.videoHeight,frames,currentTime:v.currentTime,error:v.error?.code??null};
    """), 20, "No actual decoded H.264 frames")
    assert decoded["error"] is None and decoded["duration"] > .25
    target = decoded["duration"] * .6
    execute("document.querySelector('[data-archive-player]').currentTime=arguments[0];", target)
    seek = wait_for(lambda: execute("""
      const v=document.querySelector('[data-archive-player]');
      return !v.error && !v.seeking && v.readyState>=2 && Math.abs(v.currentTime-arguments[0])<.15
        ? {time:v.currentTime,readyState:v.readyState,error:v.error?.code??null,paused:v.paused} : null;
    """, target), 20, "Seek not verified")
    assert seek["paused"] and seek["error"] is None
    execute("const v=document.querySelector('[data-archive-player]');v.pause();v.removeAttribute('src');v.load();")
    assert deployed() == before, "DEV changed during playback"
    print("SAFARI H264 PLAYBACK AND SEEK PASS", json.dumps({"deployedCommit": before, "browser": caps.get("browserVersion"), "decoded": decoded, "seek": seek}))

if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Never log raw response bodies, page content, media URLs or internal driver details.
        print("Safari playback not verified:", type(error).__name__, str(error) if isinstance(error, AssertionError) else "WebDriver or upstream unavailable", file=sys.stderr)
        sys.exit(1)
    finally:
        if SESSION:
            try:
                call("", method="DELETE")
            except Exception:
                pass
