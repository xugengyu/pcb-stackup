// State
let layers = [
  { id: 'layer-1', type: 'copper', name: 'Top Copper (L1)', thickness: 1.4, color: '#f28e2b' },
  { id: 'layer-2', type: 'dielectric', name: 'Prepreg (FR4)', thickness: 4.0, material: 'FR4', dk: 4.2 },
  { id: 'layer-3', type: 'copper', name: 'Inner Copper (L2)', thickness: 1.4, color: '#b07aa1' },
  { id: 'layer-4', type: 'dielectric', name: 'Core (FR4)', thickness: 30.0, material: 'FR4', dk: 4.5 },
  { id: 'layer-5', type: 'copper', name: 'Bottom Copper (L3)', thickness: 1.4, color: '#e15759' }
];

let vias = [
  { id: 'via-1', startLayerId: 'layer-1', endLayerId: 'layer-3', x: 250, diameter: 20 },
  { id: 'via-2', startLayerId: 'layer-3', endLayerId: 'layer-5', x: 600, diameter: 20 }
];

let activeDrag = null; // { viaId, handle: 'start'|'end'|'body', offset: {x, y} }
let activeLayerDrag = null; // { layerId, lastMouseY }
let layerYMap = {}; // Maps layerId -> { yTop, yBottom, yCenter }

// Elements
const stackupSvg = document.getElementById('stackup-svg');
const svgLayersGroup = document.getElementById('svg-layers-group');
const svgViasGroup = document.getElementById('svg-vias-group');
const svgGuidesGroup = document.getElementById('svg-guides-group');
const totalThicknessVal = document.getElementById('total-thickness-val');
const contextMenu = document.getElementById('context-menu');

const statCopperCount = document.getElementById('stat-copper-count');
const statDielectricCount = document.getElementById('stat-dielectric-count');

const btnAddCopper = document.getElementById('btn-add-copper');
const btnAddDielectric = document.getElementById('btn-add-dielectric');
const btnAddVia = document.getElementById('btn-add-via');
const btnExportXml = document.getElementById('btn-export-xml');
const btnImportXml = document.getElementById('btn-import-xml');
const fileImportInput = document.getElementById('file-import-input');

// Initialize
function init() {
  setupEventListeners();
  render();
}

function setupEventListeners() {
  btnAddCopper.addEventListener('click', () => {
    const id = 'layer-' + Date.now();
    layers.push({
      id: id,
      type: 'copper',
      name: `Inner Copper (L${getCopperLayerCount() + 1})`,
      thickness: 1.4,
      color: '#b07aa1'
    });
    render();
  });

  btnAddDielectric.addEventListener('click', () => {
    const id = 'layer-' + Date.now();
    layers.push({
      id: id,
      type: 'dielectric',
      name: 'Prepreg (FR4)',
      thickness: 4.0,
      material: 'FR4',
      dk: 4.2
    });
    render();
  });

  btnAddVia.addEventListener('click', () => {
    const copperLayers = layers.filter(l => l.type === 'copper');
    if (copperLayers.length < 2) {
      alert('You need at least 2 copper layers to create a via.');
      return;
    }
    const id = 'via-' + Date.now();
    vias.push({
      id: id,
      startLayerId: copperLayers[0].id,
      endLayerId: copperLayers[1].id,
      x: 150 + Math.random() * 600,
      diameter: 20
    });
    render();
  });

  // SVG Mouse Dragging
  stackupSvg.addEventListener('mousemove', handleSvgMouseMove);
  stackupSvg.addEventListener('mouseup', handleSvgMouseUp);
  stackupSvg.addEventListener('mouseleave', handleSvgMouseUp);

  // Global Context Menu hiding
  document.addEventListener('click', hideContextMenu);
  document.addEventListener('contextmenu', (e) => {
    if (!e.target.closest('.svg-layer') && !e.target.closest('.svg-via-body')) {
      hideContextMenu();
    }
  });

  // File I/O
  btnExportXml.addEventListener('click', exportAnsysXml);
  btnImportXml.addEventListener('click', () => fileImportInput.click());
  fileImportInput.addEventListener('change', importAnsysXml);
}

function getCopperLayerCount() {
  return layers.filter(l => l.type === 'copper').length;
}

// Get mouse position relative to SVG
function getSvgCoords(e) {
  const rect = stackupSvg.getBoundingClientRect();
  const x = (e.clientX - rect.left) * (900 / rect.width);
  const y = (e.clientY - rect.top) * (400 / rect.height);
  return { x, y };
}

// Rendering
function render() {
  calculateLayerCoordinates();
  renderSvgStackup();
  updateStats();
}

function updateStats() {
  const copper = layers.filter(l => l.type === 'copper').length;
  const dielectric = layers.filter(l => l.type === 'dielectric').length;
  statCopperCount.textContent = copper;
  statDielectricCount.textContent = dielectric;

  const totalThick = layers.reduce((acc, curr) => acc + parseFloat(curr.thickness || 0), 0);
  totalThicknessVal.textContent = totalThick.toFixed(1);
}

function calculateLayerCoordinates() {
  layerYMap = {};
  const svgHeight = 400;
  
  let totalVisualHeight = 0;
  const visualLayers = layers.map(layer => {
    let visualThickness = 0;
    if (layer.type === 'copper') {
      visualThickness = 22;
    } else {
      visualThickness = Math.max(30, Math.min(80, layer.thickness * 2.5));
    }
    totalVisualHeight += visualThickness;
    return { id: layer.id, visualThickness };
  });

  let currentY = (svgHeight - totalVisualHeight) / 2;
  if (currentY < 30) currentY = 30; // Leave space for Top trigger line

  layers.forEach((layer, index) => {
    const visualThick = visualLayers[index].visualThickness;
    layerYMap[layer.id] = {
      yTop: currentY,
      yBottom: currentY + visualThick,
      yCenter: currentY + visualThick / 2,
      visualThickness: visualThick
    };
    currentY += visualThick;
  });
}

function renderSvgStackup() {
  svgLayersGroup.innerHTML = '';
  svgViasGroup.innerHTML = '';
  
  let lastWasDielectric = false;
  let dielectricAlt = false;

  // Render Layers (Wider SVG width: 900, bounds: 50 to 850)
  layers.forEach((layer) => {
    const coords = layerYMap[layer.id];
    if (!coords) return;

    const isDragging = activeLayerDrag && activeLayerDrag.layerId === layer.id;
    let baseClass;
    if (layer.type === 'dielectric') {
      if (lastWasDielectric) {
        dielectricAlt = !dielectricAlt;
      } else {
        dielectricAlt = false;
      }
      baseClass = dielectricAlt ? 'svg-layer svg-layer-dielectric-alt' : 'svg-layer svg-layer-dielectric';
      lastWasDielectric = true;
    } else {
      baseClass = 'svg-layer svg-layer-copper';
      lastWasDielectric = false;
    }
    const finalClass = isDragging ? `${baseClass} dragging-layer` : baseClass;

    if (layer.type === 'dielectric') {
      const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      rect.setAttribute('x', '50');
      rect.setAttribute('y', coords.yTop);
      rect.setAttribute('width', '800');
      rect.setAttribute('height', coords.visualThickness);
      rect.setAttribute('rx', '2');
      rect.setAttribute('class', finalClass);
      rect.addEventListener('mousedown', (e) => startLayerDrag(e, layer.id));
      rect.addEventListener('contextmenu', (e) => showContextMenu(e, 'layer', layer.id));
      svgLayersGroup.appendChild(rect);
    } else {
      const segments = getCopperSegments(layer.id);
      segments.forEach((seg) => {
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('x', seg.x1);
        rect.setAttribute('y', coords.yTop);
        rect.setAttribute('width', seg.x2 - seg.x1);
        rect.setAttribute('height', coords.visualThickness);
        rect.setAttribute('rx', '1');
        rect.setAttribute('class', finalClass);
        rect.addEventListener('mousedown', (e) => startLayerDrag(e, layer.id));
        rect.addEventListener('contextmenu', (e) => showContextMenu(e, 'layer', layer.id));
        svgLayersGroup.appendChild(rect);
      });
    }
    
    // Create text label inside the layer
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', '60');
    text.setAttribute('y', coords.yCenter + 4);
    text.setAttribute('fill', '#ffffff');
    text.setAttribute('font-size', '10px');
    text.setAttribute('font-weight', layer.type === 'copper' ? 'bold' : 'normal');
    text.setAttribute('style', 'pointer-events: none; font-family: sans-serif; text-shadow: 1px 1px 2px rgba(0,0,0,0.8);');
    text.textContent = `${layer.name} (${layer.thickness} mil)`;
    svgLayersGroup.appendChild(text);
  });

  // Render "Add Layer" Trigger above the Top layer (if layers exist)
  if (layers.length > 0) {
    const topLayer = layers[0];
    const topCoords = layerYMap[topLayer.id];
    if (topCoords) {
      const yBtn = topCoords.yTop - 16;
      
      const addLayerGroupTop = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      addLayerGroupTop.setAttribute('class', 'add-layer-group');

      // Invisible wide rect to trigger hover
      const invisibleRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      invisibleRect.setAttribute('x', '50');
      invisibleRect.setAttribute('y', topCoords.yTop - 32);
      invisibleRect.setAttribute('width', '800');
      invisibleRect.setAttribute('height', '32');
      invisibleRect.setAttribute('fill', 'transparent');
      addLayerGroupTop.appendChild(invisibleRect);

      // Trigger line
      const triggerLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      triggerLine.setAttribute('x1', '50');
      triggerLine.setAttribute('y1', yBtn);
      triggerLine.setAttribute('x2', '850');
      triggerLine.setAttribute('y2', yBtn);
      triggerLine.setAttribute('class', 'add-layer-trigger-line');
      addLayerGroupTop.appendChild(triggerLine);

      // Copper Plus Button (Left)
      const btnCopper = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      btnCopper.setAttribute('cx', '435');
      btnCopper.setAttribute('cy', yBtn);
      btnCopper.setAttribute('r', '10');
      btnCopper.setAttribute('class', 'add-layer-trigger-btn-bg-copper');
      addLayerGroupTop.appendChild(btnCopper);

      const txtCopper = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txtCopper.setAttribute('x', '435');
      txtCopper.setAttribute('y', yBtn + 4);
      txtCopper.setAttribute('class', 'add-layer-trigger-btn-text');
      txtCopper.textContent = '+';
      addLayerGroupTop.appendChild(txtCopper);

      // Dielectric Plus Button (Right)
      const btnDielectric = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      btnDielectric.setAttribute('cx', '465');
      btnDielectric.setAttribute('cy', yBtn);
      btnDielectric.setAttribute('r', '10');
      btnDielectric.setAttribute('class', 'add-layer-trigger-btn-bg-dielectric');
      addLayerGroupTop.appendChild(btnDielectric);

      const txtDielectric = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txtDielectric.setAttribute('x', '465');
      txtDielectric.setAttribute('y', yBtn + 4);
      txtDielectric.setAttribute('class', 'add-layer-trigger-btn-text');
      txtDielectric.textContent = '+';
      addLayerGroupTop.appendChild(txtDielectric);

      // Add Copper ABOVE top layer
      btnCopper.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = 'layer-' + Date.now();
        layers.unshift({
          id: id,
          type: 'copper',
          name: `Inner Copper (L${getCopperLayerCount() + 1})`,
          thickness: 1.4,
          color: '#b07aa1'
        });
        render();
      });

      // Add Dielectric ABOVE top layer
      btnDielectric.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = 'layer-' + Date.now();
        layers.unshift({
          id: id,
          type: 'dielectric',
          name: 'Prepreg (FR4)',
          thickness: 4.0,
          material: 'FR4',
          dk: 4.2
        });
        render();
      });

      svgLayersGroup.appendChild(addLayerGroupTop);
    }
  }

  // Render "Add Layer" Trigger below the Bottom layer (if layers exist)
  if (layers.length > 0) {
    const bottomLayer = layers[layers.length - 1];
    const bottomCoords = layerYMap[bottomLayer.id];
    if (bottomCoords) {
      const yBtn = bottomCoords.yBottom + 16;
      
      const addLayerGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      addLayerGroup.setAttribute('class', 'add-layer-group');

      // Invisible wide rect to trigger hover
      const invisibleRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      invisibleRect.setAttribute('x', '50');
      invisibleRect.setAttribute('y', bottomCoords.yBottom);
      invisibleRect.setAttribute('width', '800');
      invisibleRect.setAttribute('height', '32');
      invisibleRect.setAttribute('fill', 'transparent');
      addLayerGroup.appendChild(invisibleRect);

      // Trigger line
      const triggerLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      triggerLine.setAttribute('x1', '50');
      triggerLine.setAttribute('y1', yBtn);
      triggerLine.setAttribute('x2', '850');
      triggerLine.setAttribute('y2', yBtn);
      triggerLine.setAttribute('class', 'add-layer-trigger-line');
      addLayerGroup.appendChild(triggerLine);

      // Copper Plus Button (Left)
      const btnCopper = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      btnCopper.setAttribute('cx', '435');
      btnCopper.setAttribute('cy', yBtn);
      btnCopper.setAttribute('r', '10');
      btnCopper.setAttribute('class', 'add-layer-trigger-btn-bg-copper');
      addLayerGroup.appendChild(btnCopper);

      const txtCopper = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txtCopper.setAttribute('x', '435');
      txtCopper.setAttribute('y', yBtn + 4);
      txtCopper.setAttribute('class', 'add-layer-trigger-btn-text');
      txtCopper.textContent = '+';
      addLayerGroup.appendChild(txtCopper);

      // Dielectric Plus Button (Right)
      const btnDielectric = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      btnDielectric.setAttribute('cx', '465');
      btnDielectric.setAttribute('cy', yBtn);
      btnDielectric.setAttribute('r', '10');
      btnDielectric.setAttribute('class', 'add-layer-trigger-btn-bg-dielectric');
      addLayerGroup.appendChild(btnDielectric);

      const txtDielectric = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txtDielectric.setAttribute('x', '465');
      txtDielectric.setAttribute('y', yBtn + 4);
      txtDielectric.setAttribute('class', 'add-layer-trigger-btn-text');
      txtDielectric.textContent = '+';
      addLayerGroup.appendChild(txtDielectric);

      // Add Copper BELOW bottom layer
      btnCopper.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = 'layer-' + Date.now();
        layers.push({
          id: id,
          type: 'copper',
          name: `Inner Copper (L${getCopperLayerCount() + 1})`,
          thickness: 1.4,
          color: '#b07aa1'
        });
        render();
      });

      // Add Dielectric BELOW bottom layer
      btnDielectric.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = 'layer-' + Date.now();
        layers.push({
          id: id,
          type: 'dielectric',
          name: 'Prepreg (FR4)',
          thickness: 4.0,
          material: 'FR4',
          dk: 4.2
        });
        render();
      });

      svgLayersGroup.appendChild(addLayerGroup);
    }
  }

  // Render Vias
  vias.forEach((via) => {
    const startCoords = layerYMap[via.startLayerId];
    const endCoords = layerYMap[via.endLayerId];
    if (!startCoords || !endCoords) return;

    const yStart = Math.min(startCoords.yCenter, endCoords.yCenter);
    const yEnd = Math.max(startCoords.yCenter, endCoords.yCenter);
    const yMid = (yStart + yEnd) / 2;

    const viaGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    viaGroup.setAttribute('class', 'via-group');
    viaGroup.dataset.id = via.id;

    // Hover Highlight
    const hoverBg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    hoverBg.setAttribute('x', via.x - via.diameter);
    hoverBg.setAttribute('y', yStart - 10);
    hoverBg.setAttribute('width', via.diameter * 2);
    hoverBg.setAttribute('height', (yEnd - yStart) + 20);
    hoverBg.setAttribute('class', 'via-hover-highlight');
    viaGroup.appendChild(hoverBg);

    // Drill/Body (Inner cylinder)
    const body = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    body.setAttribute('x', via.x - via.diameter / 2);
    body.setAttribute('y', yStart);
    body.setAttribute('width', via.diameter);
    body.setAttribute('height', yEnd - yStart);
    body.setAttribute('class', 'svg-via-body');
    body.addEventListener('mousedown', (e) => startViaDrag(e, via.id, 'body'));
    body.addEventListener('contextmenu', (e) => showContextMenu(e, 'via', via.id));
    viaGroup.appendChild(body);

    // Plating dash lines
    const plating = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    plating.setAttribute('x1', via.x - via.diameter / 2 + 2);
    plating.setAttribute('y1', yStart);
    plating.setAttribute('x2', via.x - via.diameter / 2 + 2);
    plating.setAttribute('y2', yEnd);
    plating.setAttribute('class', 'svg-via-plating');
    viaGroup.appendChild(plating);

    const platingR = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    platingR.setAttribute('x1', via.x + via.diameter / 2 - 2);
    platingR.setAttribute('y1', yStart);
    platingR.setAttribute('x2', via.x + via.diameter / 2 - 2);
    platingR.setAttribute('y2', yEnd);
    platingR.setAttribute('class', 'svg-via-plating');
    viaGroup.appendChild(platingR);

    // Top Pad (Flat cross-section pad) - now acts as the interactive start handle
    const padWidth = via.diameter * 1.5;
    const padHeight = 4;
    const padTop = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    padTop.setAttribute('x', via.x - padWidth / 2);
    padTop.setAttribute('y', yStart - padHeight / 2);
    padTop.setAttribute('width', padWidth);
    padTop.setAttribute('height', padHeight);
    padTop.setAttribute('rx', '1');
    padTop.setAttribute('class', 'svg-via-pad');
    padTop.addEventListener('mousedown', (e) => startViaDrag(e, via.id, 'start'));
    viaGroup.appendChild(padTop);

    // Bottom Pad (Flat cross-section pad) - now acts as the interactive end handle
    const padBot = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    padBot.setAttribute('x', via.x - padWidth / 2);
    padBot.setAttribute('y', yEnd - padHeight / 2);
    padBot.setAttribute('width', padWidth);
    padBot.setAttribute('height', padHeight);
    padBot.setAttribute('rx', '1');
    padBot.setAttribute('class', 'svg-via-pad');
    padBot.addEventListener('mousedown', (e) => startViaDrag(e, via.id, 'end'));
    viaGroup.appendChild(padBot);

    // Radius Leader Line Annotation
    const leader = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    leader.setAttribute('x1', via.x + via.diameter / 2);
    leader.setAttribute('y1', yMid);
    leader.setAttribute('x2', via.x + via.diameter / 2 + 12);
    leader.setAttribute('y2', yMid);
    leader.setAttribute('class', 'svg-via-label-line');
    viaGroup.appendChild(leader);

    // Radius Text Label Annotation
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', via.x + via.diameter / 2 + 15);
    label.setAttribute('y', yMid + 3);
    label.setAttribute('class', 'svg-via-label');
    label.textContent = `R: ${(via.diameter / 2).toFixed(1)} mil`;
    viaGroup.appendChild(label);

    svgViasGroup.appendChild(viaGroup);
  });
}

function getCopperSegments(layerId) {
  let segments = [{ x1: 50, x2: 850 }];
  const layerIdx = layers.findIndex(l => l.id === layerId);
  if (layerIdx === -1) return segments;

  vias.forEach(via => {
    const startIdx = layers.findIndex(l => l.id === via.startLayerId);
    const endIdx = layers.findIndex(l => l.id === via.endLayerId);
    if (startIdx === -1 || endIdx === -1) return;

    const minIdx = Math.min(startIdx, endIdx);
    const maxIdx = Math.max(startIdx, endIdx);

    if (layerIdx > minIdx && layerIdx < maxIdx) {
      const clearance = 8;
      const gapWidth = via.diameter + clearance * 2;
      const gapX1 = via.x - gapWidth / 2;
      const gapX2 = via.x + gapWidth / 2;

      let newSegments = [];
      segments.forEach(seg => {
        if (seg.x2 < gapX1 || seg.x1 > gapX2) {
          newSegments.push(seg);
        } else {
          if (seg.x1 < gapX1) {
            newSegments.push({ x1: seg.x1, x2: gapX1 });
          }
          if (seg.x2 > gapX2) {
            newSegments.push({ x1: gapX2, x2: seg.x2 });
          }
        }
      });
      segments = newSegments;
    }
  });

  return segments;
}

// Layer drag in SVG
function startLayerDrag(e, layerId) {
  e.preventDefault();
  e.stopPropagation();
  const coords = getSvgCoords(e);
  activeLayerDrag = {
    layerId: layerId,
    lastMouseY: coords.y
  };
  render();
}

// Via drag
function startViaDrag(e, viaId, handle) {
  e.preventDefault();
  e.stopPropagation();
  
  const coords = getSvgCoords(e);
  const via = vias.find(v => v.id === viaId);
  if (!via) return;

  activeDrag = {
    viaId,
    handle,
    initialX: via.x,
    offsetX: coords.x - via.x
  };
}

function handleSvgMouseMove(e) {
  const coords = getSvgCoords(e);

  // 1. Handle SVG Layer Reordering (drag up/down)
  if (activeLayerDrag) {
    const idx = layers.findIndex(l => l.id === activeLayerDrag.layerId);
    if (idx !== -1) {
      const currentCenterY = layerYMap[activeLayerDrag.layerId].yCenter;
      
      // Dragging Up
      if (coords.y < currentCenterY && idx > 0) {
        const aboveId = layers[idx - 1].id;
        const aboveCenterY = layerYMap[aboveId].yCenter;
        if (coords.y < aboveCenterY) {
          const temp = layers[idx];
          layers[idx] = layers[idx - 1];
          layers[idx - 1] = temp;
          activeLayerDrag.lastMouseY = coords.y;
          render();
          return;
        }
      }
      
      // Dragging Down
      if (coords.y > currentCenterY && idx < layers.length - 1) {
        const belowId = layers[idx + 1].id;
        const belowCenterY = layerYMap[belowId].yCenter;
        if (coords.y > belowCenterY) {
          const temp = layers[idx];
          layers[idx] = layers[idx + 1];
          layers[idx + 1] = temp;
          activeLayerDrag.lastMouseY = coords.y;
          render();
          return;
        }
      }
    }
    return;
  }

  // 2. Handle Via dragging
  if (!activeDrag) return;

  const via = vias.find(v => v.id === activeDrag.viaId);
  if (!via) return;

  // Horizontal position update (Wider boundaries: 70 to 830)
  const newX = Math.max(70, Math.min(830, coords.x - activeDrag.offsetX));
  via.x = newX;

  // If grabbing the via body, we only slide horizontally
  if (activeDrag.handle === 'body') {
    renderSvgStackup();
    return;
  }

  // If resizing (grabbing 'start' or 'end'), slide AND snap vertically
  const copperLayers = layers.filter(l => {
    if (l.type !== 'copper') return false;
    if (activeDrag.handle === 'start' && l.id === via.endLayerId) return false;
    if (activeDrag.handle === 'end' && l.id === via.startLayerId) return false;
    return true;
  });

  if (copperLayers.length > 0) {
    let closestLayer = copperLayers[0];
    let minDist = Math.abs(coords.y - layerYMap[closestLayer.id].yCenter);

    copperLayers.forEach(l => {
      const dist = Math.abs(coords.y - layerYMap[l.id].yCenter);
      if (dist < minDist) {
        minDist = dist;
        closestLayer = l;
      }
    });

    if (activeDrag.handle === 'start') {
      via.startLayerId = closestLayer.id;
    } else {
      via.endLayerId = closestLayer.id;
    }

    // Snap Guides (Wider limits)
    svgGuidesGroup.innerHTML = '';
    const layerCoords = layerYMap[closestLayer.id];
    
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '50');
    line.setAttribute('y1', layerCoords.yCenter);
    line.setAttribute('x2', '850');
    line.setAttribute('y2', layerCoords.yCenter);
    line.setAttribute('class', 'snap-guide');
    svgGuidesGroup.appendChild(line);

    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', '810');
    text.setAttribute('y', layerCoords.yCenter - 6);
    text.setAttribute('class', 'snap-label');
    text.textContent = 'Snap to ' + closestLayer.name;
    svgGuidesGroup.appendChild(text);
  }

  renderSvgStackup();
}

function handleSvgMouseUp() {
  if (activeLayerDrag) {
    activeLayerDrag = null;
    render();
  }
  if (activeDrag) {
    activeDrag = null;
    svgGuidesGroup.innerHTML = '';
    render();
  }
}

// Right-click custom context menus
function showContextMenu(e, type, id) {
  e.preventDefault();
  e.stopPropagation();

  contextMenu.style.display = 'block';
  contextMenu.style.left = `${e.clientX}px`;
  contextMenu.style.top = `${e.clientY}px`;

  if (type === 'layer') {
    const layer = layers.find(l => l.id === id);
    if (!layer) return;

    contextMenu.innerHTML = `
      <div class="context-menu-item" id="menu-rename-layer">Rename Layer...</div>
      <div class="context-menu-item" id="menu-thickness-layer">Change Thickness...</div>
      ${layer.type === 'dielectric' ? '<div class="context-menu-item" id="menu-dk-layer">Change Dk...</div>' : ''}
      <div class="context-menu-divider"></div>
      <div class="context-menu-item danger" id="menu-delete-layer">Delete Layer</div>
    `;

    document.getElementById('menu-rename-layer').addEventListener('click', () => {
      const newName = prompt('Enter new layer name:', layer.name);
      if (newName !== null && newName.trim() !== '') {
        layer.name = newName.trim();
        render();
      }
    });

    document.getElementById('menu-thickness-layer').addEventListener('click', () => {
      const newThick = parseFloat(prompt('Enter new thickness (mil):', layer.thickness));
      if (!isNaN(newThick) && newThick > 0) {
        layer.thickness = newThick;
        render();
      }
    });

    if (layer.type === 'dielectric') {
      document.getElementById('menu-dk-layer').addEventListener('click', () => {
        const newDk = parseFloat(prompt('Enter new Dielectric Constant (Dk):', layer.dk || 4.2));
        if (!isNaN(newDk) && newDk >= 1.0) {
          layer.dk = newDk;
          render();
        }
      });
    }

    document.getElementById('menu-delete-layer').addEventListener('click', () => {
      if (confirm(`Are you sure you want to delete ${layer.name}?`)) {
        layers = layers.filter(l => l.id !== id);
        vias = vias.filter(v => {
          const startExists = layers.some(l => l.id === v.startLayerId);
          const endExists = layers.some(l => l.id === v.endLayerId);
          return startExists && endExists;
        });
        render();
      }
    });
  } else if (type === 'via') {
    const via = vias.find(v => v.id === id);
    if (!via) return;

    contextMenu.innerHTML = `
      <div class="context-menu-item" id="menu-diameter-via">Change Radius...</div>
      <div class="context-menu-divider"></div>
      <div class="context-menu-item danger" id="menu-delete-via">Delete Via</div>
    `;

    document.getElementById('menu-diameter-via').addEventListener('click', () => {
      const currentRad = via.diameter / 2;
      const newRad = parseFloat(prompt('Enter new via radius (mil):', currentRad));
      if (!isNaN(newRad) && newRad > 0) {
        via.diameter = newRad * 2;
        render();
      }
    });

    document.getElementById('menu-delete-via').addEventListener('click', () => {
      vias = vias.filter(v => v.id !== id);
      render();
    });
  }
}

function hideContextMenu() {
  contextMenu.style.display = 'none';
}

// Ansys HFSS XML Exporter (Matches user's exact <c:Control> structure)
function exportAnsysXml() {
  let xml = '<?xml version="1.0" encoding="utf-8"?>\n';
  xml += '<c:Control xmlns:c="http://www.ansys.com/control" schemaVersion="1.0">\n';
  xml += '  <Stackup schemaVersion="1.0">\n';
  
  // 1. Materials List
  xml += '    <Materials>\n';
  const materials = {};
  layers.forEach(l => {
    if (l.type === 'copper') {
      materials['copper'] = { permittivity: 1.0, permeability: 0.999991, conductivity: 58000000, loss_tan: 0 };
    } else {
      const mat = l.material || 'FR4_epoxy';
      const dk = l.dk || 4.2;
      materials[mat] = { permittivity: dk, permeability: 1.0, conductivity: 0, loss_tan: 0.02 };
    }
  });
  
  Object.keys(materials).forEach(matName => {
    const mat = materials[matName];
    xml += `      <Material Name="${escapeXml(matName)}">\n`;
    xml += `        <Permittivity>\n`;
    xml += `          <Double>${mat.permittivity}</Double>\n`;
    xml += `        </Permittivity>\n`;
    if (mat.loss_tan > 0) {
      xml += `        <DielectricLossTangent>\n`;
      xml += `          <Double>${mat.loss_tan}</Double>\n`;
      xml += `        </DielectricLossTangent>\n`;
    }
    if (mat.conductivity > 0) {
      xml += `        <Conductivity>\n`;
      xml += `          <Double>${mat.conductivity}</Double>\n`;
      xml += `        </Conductivity>\n`;
    }
    xml += `      </Material>\n`;
  });
  xml += '    </Materials>\n';
  
  // 2. Layers (in mm, matching user example)
  xml += '    <Layers LengthUnit="mm">\n';
  layers.forEach(l => {
    const typeAttr = l.type === 'copper' ? 'conductor' : 'dielectric';
    const matAttr = l.type === 'copper' ? 'copper' : (l.material || 'FR4_epoxy');
    // 1 mil = 0.0254 mm
    const thicknessMm = parseFloat((l.thickness * 0.0254).toFixed(6));
    
    if (l.type === 'copper') {
      xml += `      <Layer Color="#8db7ca" FillMaterial="FR4_epoxy" Material="${escapeXml(matAttr)}" Name="${escapeXml(l.name)}" Thickness="${thicknessMm}" Type="${typeAttr}"/>\n`;
    } else {
      xml += `      <Layer Color="#44614c" Material="${escapeXml(matAttr)}" Name="${escapeXml(l.name)}" Thickness="${thicknessMm}" Type="${typeAttr}"/>\n`;
    }
  });
  // Add mechanical outline layer at the bottom as standard
  xml += `      <Layer Color="#353981" Name="Outline" Type="outline"/>\n`;
  xml += '    </Layers>\n';
  xml += '  </Stackup>\n';
  xml += '</c:Control>\n';

  // Trigger download
  const blob = new Blob([xml], { type: 'text/xml' });
  const url = URL.createObjectURL(blob);
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', url);
  downloadAnchor.setAttribute('download', 'hfss_stackup.xml');
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
  URL.revokeObjectURL(url);
}

function escapeXml(unsafe) {
  return unsafe.replace(/[<>&'"]/g, function (c) {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
    }
  });
}

// Ansys HFSS XML Importer (Matches user's exact <c:Control> structure)
function importAnsysXml(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function(evt) {
    try {
      const xmlText = evt.target.result;
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlText, "text/xml");
      
      const parserError = xmlDoc.getElementsByTagName("parsererror");
      if (parserError.length > 0) {
        alert('XML Parsing Error: ' + parserError[0].textContent);
        return;
      }

      const layerNodes = xmlDoc.getElementsByTagName("Layer");
      if (layerNodes.length === 0) {
        alert('No <Layer> elements found in the HFSS XML file.');
        return;
      }

      // Check the length unit (standard attribute on parent <Layers>)
      let lengthUnit = "mm";
      const layersParentNodes = xmlDoc.getElementsByTagName("Layers");
      if (layersParentNodes.length > 0) {
        lengthUnit = layersParentNodes[0].getAttribute("LengthUnit") || "mm";
      }

      // Load materials to resolve dielectric constants
      const materialMap = {};
      const materialNodes = xmlDoc.getElementsByTagName("Material");
      for (let i = 0; i < materialNodes.length; i++) {
        const node = materialNodes[i];
        const matName = node.getAttribute("Name");
        const permittivityNode = node.getElementsByTagName("Permittivity")[0];
        let dk = 4.2;
        if (permittivityNode) {
          const doubleNode = permittivityNode.getElementsByTagName("Double")[0];
          if (doubleNode) {
            dk = parseFloat(doubleNode.textContent) || 4.2;
          }
        }
        materialMap[matName] = { dk };
      }

      const parsedLayers = [];
      for (let i = 0; i < layerNodes.length; i++) {
        const node = layerNodes[i];
        const name = node.getAttribute("Name");
        const typeStr = node.getAttribute("Type").toLowerCase();
        const mat = node.getAttribute("Material") || node.getAttribute("FillMaterial") || "";
        const thickStr = node.getAttribute("Thickness");

        // Filter out outlines and other non-structural layer types
        if (typeStr === 'outline' || typeStr === 'mechanical' || typeStr === 'comment') {
          continue;
        }

        // Parse thickness based on LengthUnit
        let thickness = parseFloat(thickStr);
        if (isNaN(thickness)) thickness = 0;

        if (lengthUnit.toLowerCase() === 'mm') {
          // Convert mm to mil (1 mm = 39.3700787 mil)
          thickness = parseFloat((thickness / 0.0254).toFixed(2));
        } else if (lengthUnit.toLowerCase() === 'um') {
          // Convert um to mil
          thickness = parseFloat((thickness / 25.4).toFixed(2));
        }

        // If a conductor thickness is 0 (or surface), set a typical 1.4mil copper thickness
        if (thickness === 0 && (typeStr === 'conductor' || typeStr === 'signal')) {
          thickness = 1.4;
        }

        const type = (typeStr === 'conductor' || typeStr === 'signal') ? 'copper' : 'dielectric';
        const dk = materialMap[mat] ? materialMap[mat].dk : (type === 'copper' ? undefined : 4.2);

        parsedLayers.push({
          id: `layer-${Date.now()}-${i}`,
          type: type,
          name: name,
          thickness: thickness || 1.0,
          material: mat,
          dk: dk
        });
      }

      layers = parsedLayers;
      vias = []; // Reset vias to avoid broken start/end references
      render();
      alert('PCB Stackup successfully imported from HFSS XML file!');
    } catch(err) {
      alert('Error parsing HFSS XML file: ' + err.message);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

// Run app
init();
