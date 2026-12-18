import * as fabricModule from 'fabric';
import { currentNoteId, colour, type } from './notelogic.js';

const fabric =
  fabricModule.fabric ||
  fabricModule.default?.fabric ||
  fabricModule.default ||
  window.fabric;

export const canvas = new fabric.Canvas("drawCanvas");

canvas.isDrawingMode = true;
canvas.freeDrawingBrush.width = 3;

function updateBrushColor() {
  const textColor = getComputedStyle(document.documentElement)
    .getPropertyValue('--text')
    .trim();

  canvas.freeDrawingBrush.color = textColor || '#141414';
}

updateBrushColor();
const observer = new MutationObserver(() => {
  updateBrushColor();
});

observer.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['class']
});
canvas.freeDrawingBrush.strokeLineCap = "round";

let allStrokes = [];
export let canvasJsonData;

export function setCanvasJsonData(data) {
  canvasJsonData = data;
}

canvas.on("path:created", (e) => {
  const path = e.path;

  const currentStroke = path.path.map((point) => {
    return {
      x: point[point.length - 2],
      y: point[point.length - 1],
    };
  });

  allStrokes.push(currentStroke);

  // send update now
  canvasJsonData = canvas.toJSON();
  if (currentNoteId)
    window.electronAPI.onUpdateContent({
      id: currentNoteId,
      colour: colour,
      type: 2,
      canvas_json: canvasJsonData,
    });
});

document.getElementById("clearBtn").addEventListener("click", () => {
  if (type == 2) {
  canvas.clear();
  allStrokes = [];
  canvasJsonData = canvas.toJSON();
  if (currentNoteId)
    window.electronAPI.onUpdateContent({
      id: currentNoteId,
      colour: colour,
      type: 2,
      canvas_json: canvasJsonData,
    });
  }
});
