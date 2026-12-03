export function examTools(isMath, advanced) {
  const root = document.createElement('section');
  root.innerHTML = '<details><summary>Blackboard</summary><button type="button">Clear board</button><div class="row"><button data-pan="-1">Pan left</button><button data-pan="1">Pan right</button><button data-pan="-2">Pan up</button><button data-pan="2">Pan down</button></div><canvas width="800" height="300" aria-label="Drawing board"></canvas></details>';
  const canvas = root.querySelector('canvas');
  const context = canvas.getContext('2d');
  canvas.setAttribute('aria-label', 'Infinite drawing board');
  let offset = [0, 0], previous;
  const lines = [];
  function draw() {
    context.clearRect(0, 0, 800, 300);
    context.strokeStyle = '#e4ebe7';
    context.lineWidth = 2;
    for (const [a,b] of lines) {
      context.beginPath();
      context.moveTo(a[0]-offset[0], a[1]-offset[1]);
      context.lineTo(b[0]-offset[0], b[1]-offset[1]);
      context.stroke();
    }
  }
  function point(event) {
    const box = canvas.getBoundingClientRect();
    return [(event.clientX-box.left)*800/box.width+offset[0], (event.clientY-box.top)*300/box.height+offset[1]];
  }
  canvas.onpointerdown = event => {
    canvas.setPointerCapture(event.pointerId);
    previous = point(event);
  };
  canvas.onpointermove = event => {
    if (!previous) return;
    const next = point(event);
    lines.push([previous, next]);
    previous = next;
    draw();
  };
  canvas.onlostpointercapture = () => { previous = undefined; };
  root.querySelector('button').onclick = () => { lines.length = 0; draw(); };
  root.querySelectorAll('[data-pan]').forEach(button => {
    button.onclick = () => {
      const direction = Number(button.dataset.pan);
      offset[Math.abs(direction)-1] += Math.sign(direction)*200;
      draw();
    };
  });
  if (!isMath) return root;
  const calculator = document.createElement('details');
  calculator.innerHTML = '<summary>Calculator</summary><div class="row"><input type="number" aria-label="First number"><select aria-label="Operation"><option>+</option><option>−</option><option>×</option><option>÷</option></select><input type="number" aria-label="Second number"><button>Calculate</button></div><output aria-live="polite"></output>';
  const [a,b] = calculator.querySelectorAll('input');
  const operations = { '+': (x,y)=>x+y, '−': (x,y)=>x-y, '×': (x,y)=>x*y, '÷': (x,y)=>x/y };
  calculator.querySelector('button').onclick = () => {
    const answer = operations[calculator.querySelector('select').value](a.valueAsNumber,b.valueAsNumber);
    calculator.querySelector('output').textContent = Number.isFinite(answer) ? answer : 'Undefined';
  };
  root.append(calculator);
  if (advanced) {
    const graph = document.createElement('details');
    graph.innerHTML = '<summary>Graphing calculator</summary><p>Plot y = ax² + bx + c</p><div class="row"><label>a <input type="number" value="0"></label><label>b <input type="number" value="1"></label><label>c <input type="number" value="0"></label><button>Plot</button></div><canvas width="800" height="300" aria-label="Function graph"></canvas>';
    graph.querySelector('button').onclick = () => {
      const [a,b,c] = Array.from(graph.querySelectorAll('input'), input => input.valueAsNumber);
      const ctx = graph.querySelector('canvas').getContext('2d');
      ctx.clearRect(0,0,800,300);
      ctx.strokeStyle = '#718c7e';
      ctx.beginPath(); ctx.moveTo(0,150); ctx.lineTo(800,150);
      ctx.moveTo(400,0); ctx.lineTo(400,300); ctx.stroke();
      ctx.strokeStyle = '#3CB85C';
      ctx.beginPath();
      for (let px = 0; px <= 800; px++) {
        const x = (px-400)/15;
        const py = 150-15*(a*x*x+b*x+c);
        if (px === 0) ctx.moveTo(px,py);
        else ctx.lineTo(px,py);
      }
      ctx.stroke();
    };
    root.append(graph);
  }
  return root;
}

export function videoFor(stream) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  video.play().catch(() => {});
  return video;
}

export function capture(video) {
  if (!video?.videoWidth || !video.srcObject?.active) return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(640, video.videoWidth);
  canvas.height = Math.round(canvas.width*video.videoHeight/video.videoWidth);
  canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg', .55);
}
