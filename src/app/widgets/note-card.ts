import { defineWidget } from '../../core';

/**
 * Generative UI for starter_note_read: the note as a card, with a button that
 * opens the list through tools/call. The tool's text answer still stands alone.
 */
export const noteCard = defineWidget('starter', {
  name: 'note-card',
  title: 'Note',
  css: 'h1{font-size:18px;margin:0 0 4px}pre{white-space:pre-wrap;font:inherit;margin:12px 0}ul{padding-left:18px;margin:8px 0 0}',
  render: `
  var h = document.createElement('h1'); h.textContent = data.title || 'Note'; root.appendChild(h);
  var v = document.createElement('div'); v.className = 'muted'; v.textContent = data.version ? 'Version ' + data.version : ''; root.appendChild(v);
  var b = document.createElement('pre'); b.textContent = data.body || ''; root.appendChild(b);
  var btn = document.createElement('button'); btn.textContent = 'Show my other notes'; root.appendChild(btn);
  btn.onclick = function(){
    btn.disabled = true;
    app.callTool('starter_notes_list', {limit: 10}).then(function(r){
      var ul = document.createElement('ul');
      ((r && r.structuredContent && r.structuredContent.notes) || []).forEach(function(n){ var li = document.createElement('li'); li.textContent = n.title; ul.appendChild(li); });
      root.appendChild(ul);
    });
  };`,
});
