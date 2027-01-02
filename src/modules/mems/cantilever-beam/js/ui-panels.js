/**
 * ui-panels.js - Workbench tabs, the layer list, the architecture tree and the folding sections.
 */

function switchWorkbenchTab(tab) {
  document.querySelectorAll('.wb-tab-btn').forEach(function (b) {
    var on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  document.querySelectorAll('.wb-pane').forEach(function (p) { p.classList.toggle('active', p.id === 'wb-pane-' + tab); });
  if (tab === 'controls') drawGraphs();
}
document.querySelectorAll('.wb-tab-btn').forEach(function (b) { b.addEventListener('click', function () { switchWorkbenchTab(b.dataset.tab); }); });

// Layer list: a click on the name shows or hides the layer
var layerButtons = {};
LAYERS.forEach(function (layer) {
  var item = document.createElement('div');
  item.className = 'unified-layer-item';
  item.innerHTML = '<button type="button" class="layer-toggle" aria-pressed="true" title="Show or hide this layer">' +
    '<span class="swatch" style="background:var(' + layer.color + ')"></span><span class="layer-name">' + layer.name + '</span><span class="layer-state"></span></button>' +
    '<div class="unified-layer-desc">' + layer.desc + '</div>';
  document.getElementById('layers-body').appendChild(item);
  layerButtons[layer.key] = item.querySelector('button');
  layerButtons[layer.key].addEventListener('click', function () { setLayerVisible(layer.key, !groups[layer.key].visible); });
});

function setLayerVisible(key, visible) {
  groups[key].visible = visible;
  layerButtons[key].setAttribute('aria-pressed', String(visible));
}

// Architecture tree
function renderTree(nodes) {
  var list = document.createElement('ul');
  nodes.forEach(function (node) {
    var item = document.createElement('li'), row = document.createElement('div');
    row.className = 'node';
    row.dataset.id = node.id || '';
    row.innerHTML = '<span class="bullet">' + (node.children ? '▸' : '·') + '</span><span>' + node.label + '</span>';
    if (node.id) row.addEventListener('click', function () { selectById(node.id); });
    item.appendChild(row);
    if (node.children) item.appendChild(renderTree(node.children));
    list.appendChild(item);
  });
  return list;
}
document.getElementById('tree').appendChild(renderTree(TREE));

// Folding sections
document.querySelectorAll('.wb-accordion-head[data-target]').forEach(function (head) {
  head.addEventListener('click', function () {
    document.getElementById(head.dataset.target).classList.toggle('hidden');
    head.querySelector('.wb-chev').classList.toggle('closed');
  });
});
