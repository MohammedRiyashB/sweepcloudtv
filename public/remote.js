(() => {
  const $=id=>document.getElementById(id);
  let socket=null, code="";
  const params=new URLSearchParams(location.search);
  const preset=params.get("code");
  if(preset){$("pairInput").value=preset.slice(0,6);}
  function setConnected(ok,text) {
    $("connection").classList.toggle("online",ok);
    $("connection").innerHTML="<i></i> "+(text || (ok?"CONNECTED":"NOT CONNECTED"));
  }
  function connect(value) {
    code=value.replace(/\D/g,"").slice(0,6);
    if(code.length!==6){$("pairMessage").textContent="Enter all six digits.";return;}
    if(socket)socket.close();
    $("pairMessage").textContent="Connecting to SWEEP TV…";
    const scheme=location.protocol==="https:"?"wss":"ws";
    socket=new WebSocket(scheme+"://"+location.host+"/ws/remote/"+code);
    let heartbeatTimer=null;\n    socket.onopen=()=>{setConnected(true);$("pairing").classList.add("hidden");$("remoteControl").classList.remove("hidden");heartbeatTimer=setInterval(()=>send("HEARTBEAT"),20000);};
    socket.onmessage=e=>{try{const d=JSON.parse(e.data);if(d.type==="connected"&&!d.tv_connected){setConnected(false,"TV NOT ONLINE");$("pairMessage").textContent="Remote linked. Open the TV pairing screen.";}}catch{}};
    socket.onerror=()=>{$("pairMessage").textContent="Could not connect. Check the pairing code and try again.";setConnected(false);};
    socket.onclose=()=>{if(heartbeatTimer)clearInterval(heartbeatTimer);setConnected(false);};
  }
  function send(command,value) {
    if(!socket||socket.readyState!==WebSocket.OPEN){setConnected(false);return;}
    socket.send(JSON.stringify({type:"command",command,value:value??null}));
  }
  $("pairForm").addEventListener("submit",e=>{e.preventDefault();connect($("pairInput").value);});
  $("disconnect").addEventListener("click",()=>{if(socket)socket.close();socket=null;$("remoteControl").classList.add("hidden");$("pairing").classList.remove("hidden");setConnected(false);});
  document.querySelectorAll("[data-num]").forEach(b=>b.addEventListener("click",()=>send("NUMBER",b.dataset.num)));
  document.querySelectorAll("[data-cmd]").forEach(b=>b.addEventListener("click",()=>send(b.dataset.cmd)));
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&socket&&socket.readyState!==WebSocket.OPEN)setConnected(false,"RECONNECT REQUIRED");});
})();