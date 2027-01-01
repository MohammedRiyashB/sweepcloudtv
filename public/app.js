(() => {
  const $ = (id) => document.getElementById(id);
  const video = $("liveVideo");
  let channels = [];
  let current = -1;
  let hls = null;
  let pairCode = null;
  let socket = null;
  let numberBuffer = "";
  let numberTimer = null;
  let osdTimer = null;
  let activePanel = null;
  let previousChannel = -1;
  let appStarted = false;

  const saved = localStorage.getItem("sweep_playlist_text");
  const savedUrl = localStorage.getItem("sweep_playlist_url") || "";
  $("playlistUrl").value = savedUrl;
  if (saved) $("playlistText").value = saved;

  function parseM3U(text) {
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
    const list = [];
    let info = null;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("#EXTINF")) {
        const name = line.split(",").slice(1).join(",").trim() || "Untitled channel";
        const attr = (key) => {
          const match = line.match(new RegExp(key + '="([^"]*)"','i'));
          return match ? match[1] : "";
        };
        info = {name, logo:attr("tvg-logo"), group:attr("group-title") || "Live TV", id:attr("tvg-id")};
      } else if (!line.startsWith("#") && info) {
        list.push({...info, url:line});
        info = null;
      }
    }
    return list;
  }

  function message(text, ok=true) {
    $("settingsMessage").textContent = text;
    $("settingsMessage").style.color = ok ? "#9de2bd" : "#ff9e9e";
  }

  function closePanels() {
    ["channelDrawer","guidePanel","appsPanel","settingsPanel","pairPanel","browserPanel"].forEach(id => $(id).classList.add("hidden"));
    activePanel = null;
  }
  function openPanel(id) {
    closePanels();
    $(id).classList.remove("hidden");
    activePanel = id;
    const first = $(id).querySelector("button,input,textarea");
    if (first) first.focus();
  }
  function showOsd(channel) {
    $("osdNumber").textContent = String(channel.index + Number($("startNumber").value || 1)).padStart(3,"0");
    $("osdName").textContent = channel.name;
    $("osdGroup").textContent = channel.group.toUpperCase();
    $("channelOsd").classList.remove("hidden");
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => $("channelOsd").classList.add("hidden"), 3500);
  }
  function playChannel(index) {
    if (!channels.length) { openPanel("settingsPanel"); message("Add an M3U playlist to start watching.", false); return; }
    index = (index + channels.length) % channels.length;
    previousChannel = current;
    current = index;
    const channel = channels[current];
    if (hls) { hls.destroy(); hls = null; }
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (window.Hls && Hls.isSupported() && !video.canPlayType("application/vnd.apple.mpegurl")) {
      hls = new Hls({enableWorker:true,lowLatencyMode:true,backBufferLength:30});
      hls.loadSource(channel.url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(()=>{}));
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) $("liveStatus").textContent = "STREAM ERROR";
      });
    } else {
      video.src = channel.url;
      video.play().catch(() => { $("liveStatus").textContent = "PRESS PLAY TO START"; });
    }
    $("liveStatus").textContent = "LIVE TV";
    $("heroTitle").innerHTML = channel.name.replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
    $("heroDescription").textContent = channel.group + " · " + (current + 1) + " of " + channels.length + " channels";
    $("heroKicker").textContent = "NOW PLAYING · " + String(current + 1).padStart(3,"0");
    $("guideNow").textContent = channel.name;
    showOsd(channel);
    renderChannels();
    renderGuide();
  }
  function renderChannels() {
    const root = $("channelList");
    root.innerHTML = "";
    if (!channels.length) { root.innerHTML = '<div class="empty-state">No channels loaded. Open Settings to add an M3U playlist.</div>'; return; }
    channels.forEach((ch, i) => {
      const button = document.createElement("button");
      button.className = "channel-item focusable" + (i === current ? " active" : "");
      button.innerHTML = '<span class="channel-index">' + String(i + Number($("startNumber").value || 1)).padStart(3,"0") + '</span>' +
        (ch.logo ? '<img class="channel-logo" src="' + ch.logo.replace(/"/g,"%22") + '" onerror="this.style.visibility=\'hidden\'">' : '<span class="channel-logo"></span>') +
        '<span class="channel-meta"><b></b><small></small></span>' + (i===current?'<span class="channel-playing">LIVE</span>':'');
      button.querySelector(".channel-meta b").textContent = ch.name;
      button.querySelector(".channel-meta small").textContent = ch.group;
      button.addEventListener("click", () => { playChannel(i); closePanels(); });
      root.appendChild(button);
    });
  }
  function renderGuide() {
    const root = $("guideList"); root.innerHTML = "";
    channels.forEach((ch,i) => {
      const row = document.createElement("button"); row.className = "channel-item focusable" + (i===current?" active":"");
      row.innerHTML = '<span class="channel-index">'+String(i+1).padStart(3,"0")+'</span><span class="channel-meta"><b></b><small></small></span><span class="channel-playing">'+(i===current?"NOW":"LIVE")+'</span>';
      row.querySelector("b").textContent=ch.name; row.querySelector("small").textContent=ch.group;
      row.addEventListener("click",()=>{playChannel(i);closePanels();}); root.appendChild(row);
    });
  }
  function applyPlaylist(text, url="") {
    const parsed = parseM3U(text);
    if (!parsed.length) { message("No valid channels found. Check the M3U format.", false); return; }
    channels = parsed;
    localStorage.setItem("sweep_playlist_text", text);
    localStorage.setItem("sweep_playlist_url", url);
    $("playlistText").value = text; $("playlistUrl").value = url;
    message("Loaded " + channels.length + " channels successfully.");
    renderChannels(); renderGuide();
    closePanels(); $("welcome").classList.add("hidden"); $("homeHub").classList.remove("hidden");
    if (current < 0) playChannel(0);
  }
  async function loadUrl() {
    const url = $("playlistUrl").value.trim();
    if (!url) { message("Enter your M3U playlist URL.", false); return; }
    message("Loading playlist…");
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("HTTP " + response.status);
      applyPlaylist(await response.text(), url);
    } catch (err) {
      message("Browser blocked this URL or it is unavailable ("+err.message+"). Download the M3U file, then upload or paste it here.", false);
    }
  }
  function connectRemote() {
    fetch("/api/pair",{method:"POST"}).then(r=>r.json()).then(data=>{
      pairCode=data.code;
      $("pairCode").textContent=pairCode;
      $("remoteUrl").textContent=location.host+"/remote";
      $("pairStatus").textContent="Waiting for phone to connect…";
      const scheme=location.protocol==="https:"?"wss":"ws";
      socket=new WebSocket(scheme+"://"+location.host+"/ws/tv/"+pairCode);
      let heartbeatTimer=null;\n      socket.onopen=()=>{ heartbeatTimer=setInterval(()=>{ if(socket && socket.readyState===WebSocket.OPEN) socket.send(JSON.stringify({type:"heartbeat",role:"tv"})); },20000); };\n      socket.onmessage=(event)=>{
        let data; try{data=JSON.parse(event.data)}catch{return}
        if(data.type==="connected") $("pairStatus").textContent="TV control channel ready. Enter the code on your phone.";
        else if(data.type==="remote_connected") $("pairStatus").textContent="Phone remote connected.";
        else if(data.type==="command") handleCommand(data.command,data.value);
      };
      socket.onclose=()=>{ if(heartbeatTimer) clearInterval(heartbeatTimer); $("pairStatus").textContent="Connection ended. Close and pair again."; };
    }).catch(()=>{$("pairStatus").textContent="Could not create a remote session. Check your connection.";});
  }
  function handleCommand(command, value) {
    switch(command) {
      case "POWER": $("standby").classList.toggle("hidden"); if(!$("standby").classList.contains("hidden")) video.pause(); else if(current>=0) video.play().catch(()=>{}); break;
      case "CH_UP": playChannel(current+1); break;
      case "CH_DOWN": playChannel(current-1); break;
      case "PRE_CH": if(previousChannel>=0) playChannel(previousChannel); break;
      case "VOL_UP": video.volume=Math.min(1,video.volume+.05); break;
      case "VOL_DOWN": video.volume=Math.max(0,video.volume-.05); break;
      case "MUTE": video.muted=!video.muted; break;
      case "HOME": closePanels(); $("welcome").classList.add("hidden"); $("homeHub").classList.toggle("hidden"); break;
      case "BACK": case "RETURN": case "EXIT": closePanels(); break;
      case "SOURCE": openPanel("settingsPanel"); break;
      case "CH_LIST": openPanel("channelDrawer"); renderChannels(); break;
      case "GUIDE": openPanel("guidePanel"); renderGuide(); break;
      case "INFO": if(current>=0) showOsd(channels[current]); break;
      case "MENU": openPanel("settingsPanel"); break;
      case "TOOLS": openPanel("appsPanel"); break;
      case "UP": moveFocus(-1); break;
      case "DOWN": moveFocus(1); break;
      case "LEFT": moveFocus(-1); break;
      case "RIGHT": moveFocus(1); break;
      case "OK": { const active=document.activeElement; if(active && active!==document.body) active.click(); else if(activePanel) { const f=$(activePanel).querySelector("button"); if(f)f.click(); } else $("watchNow").click(); break; }
      case "PLAY_PAUSE": if(video.paused) video.play().catch(()=>{}); else video.pause(); break;
      case "NETFLIX": window.open("https://www.netflix.com","_blank","noopener"); break;
      case "PRIME": window.open("https://www.primevideo.com","_blank","noopener"); break;
      case "RED": openPanel("channelDrawer"); break;
      case "GREEN": openPanel("guidePanel"); break;
      case "YELLOW": openPanel("appsPanel"); break;
      case "BLUE": openPanel("settingsPanel"); break;
      case "TX_MIX": openPanel("appsPanel"); break;
      default:
        if(command==="NUMBER") {
          numberBuffer += String(value);
          clearTimeout(numberTimer);
          numberTimer=setTimeout(()=>{
            const n=parseInt(numberBuffer,10)-Number($("startNumber").value||1);
            numberBuffer="";
            if(Number.isFinite(n)&&n>=0&&n<channels.length) playChannel(n);
          },1100);
        }
    }
  }
  function moveFocus(direction) {
    const root=activePanel ? $(activePanel) : $("homeHub");
    const items=[...root.querySelectorAll("button:not([disabled]),input,textarea")].filter(el=>!el.classList.contains("close-btn"));
    if(!items.length)return;
    let i=items.indexOf(document.activeElement); i=(i+direction+items.length)%items.length; items[i].focus();
  }
  function startTV() {
    appStarted=true;
    $("welcome").classList.add("hidden");
    $("homeHub").classList.remove("hidden");
    if(current>=0) video.play().catch(()=>{});
    const root=$("tvApp");
    if(root.requestFullscreen) root.requestFullscreen().catch(()=>{});
  }
  $("startTv").addEventListener("click",startTV);
  $("openSetup").addEventListener("click",()=>openPanel("settingsPanel"));
  $("watchNow").addEventListener("click",()=>{if(current>=0){closePanels();$("homeHub").classList.add("hidden");video.play().catch(()=>{});}else openPanel("settingsPanel");});
  $("openGuide").addEventListener("click",()=>{openPanel("guidePanel");renderGuide();});
  $("loadUrl").addEventListener("click",loadUrl);
  $("loadText").addEventListener("click",()=>applyPlaylist($("playlistText").value));
  $("playlistFile").addEventListener("change",async e=>{const file=e.target.files[0];if(file)applyPlaylist(await file.text());});
  $("clearPlaylist").addEventListener("click",()=>{localStorage.removeItem("sweep_playlist_text");localStorage.removeItem("sweep_playlist_url");channels=[];current=-1;video.pause();video.removeAttribute("src");renderChannels();renderGuide();message("Saved playlist removed.");});
  document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.close).classList.add("hidden")));
  document.querySelectorAll(".app-tile").forEach(b=>b.addEventListener("click",()=>{const a=b.dataset.action;if(a==="channels"){openPanel("channelDrawer");renderChannels();}if(a==="guide"){openPanel("guidePanel");renderGuide();}if(a==="apps")openPanel("appsPanel");if(a==="settings")openPanel("settingsPanel");if(a==="remote"){openPanel("pairPanel");connectRemote();}}));
  document.querySelectorAll(".app-card").forEach(b=>b.addEventListener("click",()=>{if(b.dataset.url)window.open(b.dataset.url,"_blank","noopener");else if(b.dataset.action==="settings")openPanel("settingsPanel");else if(b.dataset.action==="browser")openPanel("browserPanel");}));
  $("openAddress").addEventListener("click",()=>{let url=$("browserAddress").value.trim();if(url){if(!/^https?:\/\//i.test(url))url="https://"+url;window.open(url,"_blank","noopener");}});
  document.addEventListener("keydown",e=>{
    if(e.target.matches("input,textarea"))return;
    if(/^\d$/.test(e.key)){handleCommand("NUMBER",e.key);return;}
    const map={ArrowUp:"UP",ArrowDown:"DOWN",ArrowLeft:"LEFT",ArrowRight:"RIGHT",Enter:"OK",Escape:"BACK",Backspace:"BACK",PageUp:"CH_UP",PageDown:"CH_DOWN",Home:"HOME"};
    if(map[e.key]){e.preventDefault();handleCommand(map[e.key]);}
  });
  $("clock").textContent=new Intl.DateTimeFormat([], {hour:"2-digit",minute:"2-digit"}).format(new Date());
  setInterval(()=>$("clock").textContent=new Intl.DateTimeFormat([], {hour:"2-digit",minute:"2-digit"}).format(new Date()),30000);
  if(saved){channels=parseM3U(saved);renderChannels();renderGuide();if(channels.length){$("welcome").classList.add("hidden");$("homeHub").classList.remove("hidden");playChannel(0);}}
  $("liveVideo").volume=.8;
  window.addEventListener("beforeunload",()=>{if(socket)socket.close();if(hls)hls.destroy();});
})();