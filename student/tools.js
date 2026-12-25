// Board strokes are short segments [[x1,y1],[x2,y2]] in board coordinates.
// distanceToSegment and eraseAt are pure so they can be unit-tested.
export function distanceToSegment(p, a, b) {
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const length = dx*dx + dy*dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / length)) : 0;
  return Math.hypot(p[0]-(a[0]+t*dx), p[1]-(a[1]+t*dy));
}
export const ERASER_RADIUS = 18;
// Removes every stroke segment that passes within radius of the point.
export function eraseAt(lines, p, radius = ERASER_RADIUS) {
  let removed = 0;
  for (let i = lines.length-1; i >= 0; i--) {
    if (distanceToSegment(p, lines[i][0], lines[i][1]) <= radius) { lines.splice(i, 1); removed++; }
  }
  return removed;
}

// Math reference sheet: our own wording and layout, standard formulas only.
export const REFERENCE_SHEET = Object.freeze([
  ['Area', [
    ['Rectangle', 'A = length × width'],
    ['Triangle', 'A = ½ × base × height'],
    ['Circle', 'A = π r²'],
  ]],
  ['Circle', [
    ['Circumference', 'C = 2 π r'],
    ['Full turn', '360° = 2π radians'],
  ]],
  ['Right triangles', [
    ['Pythagorean theorem', 'a² + b² = c²  (c is the hypotenuse)'],
    ['30°–60°–90°', 'sides x, x√3, 2x'],
    ['45°–45°–90°', 'sides s, s, s√2'],
  ]],
  ['Volume', [
    ['Rectangular box', 'V = length × width × height'],
    ['Cylinder', 'V = π r² h'],
    ['Sphere', 'V = (4/3) π r³'],
    ['Cone', 'V = (1/3) π r² h'],
    ['Pyramid', 'V = (1/3) × length × width × height'],
  ]],
  ['Angles', [
    ['Triangle', 'interior angles add up to 180°'],
  ]],
]);

function referenceSheet() {
  const sheet = document.createElement('details');
  sheet.className = 'reference-sheet';
  const summary = document.createElement('summary');
  summary.textContent = 'Reference sheet';
  sheet.append(summary);
  const grid = document.createElement('div');
  grid.className = 'reference-grid';
  for (const [title, rows] of REFERENCE_SHEET) {
    const group = document.createElement('section');
    const heading = document.createElement('h4');
    heading.textContent = title;
    const list = document.createElement('dl');
    for (const [name, formula] of rows) {
      const term = document.createElement('dt');
      term.textContent = name;
      const value = document.createElement('dd');
      value.textContent = formula;
      list.append(term, value);
    }
    group.append(heading, list);
    grid.append(group);
  }
  sheet.append(grid);
  return sheet;
}

export function examTools(isMath, advanced) {
  const root = document.createElement('section');
  root.innerHTML = '<details class="blackboard"><summary>Blackboard</summary><div class="row board-tools" role="group" aria-label="Board tools"><button type="button" data-mode="draw" aria-pressed="true">Pen</button><button type="button" data-mode="erase" aria-pressed="false">Eraser</button><button type="button" data-mode="move" aria-pressed="false">Move board</button><button type="button" data-clear>Clear board</button><button data-pan="-1">Pan left</button><button data-pan="1">Pan right</button><button data-pan="-2">Pan up</button><button data-pan="2">Pan down</button></div><canvas width="1200" height="600" aria-label="Drawing board. Draw with pointer; enable Move board to pan by dragging."></canvas></details>';
  const canvas = root.querySelector('canvas');
  const context = canvas.getContext('2d');
  canvas.setAttribute('aria-label', 'Drawing board. Choose Pen to draw, Eraser to rub out strokes, or Move board to pan.');
  const modeButtons=[...root.querySelectorAll('[data-mode]')];
  let offset = [0, 0], previous, mode='draw', dragging=false, dragPoint, erasing=false;
  const lines = [];
  function draw() {
    context.clearRect(0, 0, canvas.width, canvas.height);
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
    return [(event.clientX-box.left)*canvas.width/box.width+offset[0], (event.clientY-box.top)*canvas.height/box.height+offset[1]];
  }
  const cursors={draw:'crosshair',erase:'cell',move:'grab'};
  function setMode(next){
    mode=next;
    for(const button of modeButtons)button.setAttribute('aria-pressed',String(button.dataset.mode===mode));
    canvas.style.cursor=cursors[mode];
    canvas.dataset.mode=mode;
  }
  for(const button of modeButtons)button.onclick=()=>setMode(button.dataset.mode);
  setMode('draw');
  canvas.onpointerdown = event => {
    canvas.setPointerCapture(event.pointerId);
    if(mode==='move'){dragging=true;dragPoint=[event.clientX,event.clientY];canvas.style.cursor='grabbing';}
    else if(mode==='erase'){erasing=true;if(eraseAt(lines,point(event)))draw();}
    else previous = point(event);
  };
  canvas.onpointermove = event => {
    if(dragging){
      const box=canvas.getBoundingClientRect();
      offset[0]-=(event.clientX-dragPoint[0])*canvas.width/box.width;
      offset[1]-=(event.clientY-dragPoint[1])*canvas.height/box.height;
      dragPoint=[event.clientX,event.clientY];draw();return;
    }
    if (erasing) { if (eraseAt(lines, point(event))) draw(); return; }
    if (!previous) return;
    const next = point(event);
    lines.push([previous, next]);
    previous = next;
    draw();
  };
  canvas.onpointerup=()=>{dragging=false;erasing=false;previous=undefined;canvas.style.cursor=cursors[mode];};
  canvas.onlostpointercapture = () => { previous = undefined;dragging=false;erasing=false; };
  root.querySelector('[data-clear]').onclick = () => { lines.length = 0; draw(); };
  root.querySelectorAll('[data-pan]').forEach(button => {
    button.onclick = () => {
      const direction = Number(button.dataset.pan);
      offset[Math.abs(direction)-1] += Math.sign(direction)*200;
      draw();
    };
  });
  if (!isMath) return root;
  root.append(referenceSheet());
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
