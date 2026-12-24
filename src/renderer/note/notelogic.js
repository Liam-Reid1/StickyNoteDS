import './notestyle.css';
import 'font-awesome/css/font-awesome.min.css';
import { availableColours } from './colourlogic.js';
import { canvas, setCanvasJsonData } from './drawinglogic.js';
import { imageData, setImageData } from './imagelogic.js';

export let currentNoteId = null;
let clickTimer = null;
const DELAY = 250;
export let colour = "yellow";
export let type = 1;

const colourButtons = document.querySelectorAll(".colour-btn");
const addColour = document.querySelectorAll(".add-colour");
const paintColour = document.querySelectorAll(".paint-colour");
const textColour = document.querySelectorAll(".text-colour");
const drawColour = document.querySelectorAll(".draw-colour");
const imageColour = document.querySelectorAll(".image-colour");
const overlay = document.getElementById("overlayWindow");

let hasSignaledReady = false;

function signalReadyWhenPainted() {
  if (hasSignaledReady) return;
  hasSignaledReady = true;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      window.electronAPI.notifyReady();
    });
  });
}

window.electronAPI.onLoadContent((data) => {
  currentNoteId = data.id;
  colour = availableColours.has(data.colour) ? data.colour : "yellow";
  document.documentElement.className = "";
  document.documentElement.classList.add(colour);
  const noteArea = document.getElementById("noteArea");
  const canvasContainer = document.getElementById("canvasContainer");
  const imageContainer = document.getElementById("imageContainer");
  type = data.type;
  if (data.type == 1) {
    noteArea.style.display = "flex";
    noteArea.value = data.content || "";
    signalReadyWhenPainted(); // Text is synchronous, paint immediately
  } else if (data.type == 2) {
    noteArea.value = null;
    document.getElementById("clearBtn").style.display = "inline-block";
    canvasContainer.style.display = "flex";
    if (data.canvas_json) {
      canvas.loadFromJSON(data.canvas_json, () => { // Fabric.js takes more time
        canvas.renderAll();
        signalReadyWhenPainted();
      });
    } else {
      canvas.renderAll();
      signalReadyWhenPainted();
    }
  } else if (data.type == 3) {
    noteArea.value = null;
    document.getElementById("clearBtn").style.display = "inline-block";
    imageContainer.style.display = "flex";
    setImageData(data.content);
    signalReadyWhenPainted();
  } else {
    // Catch-all so the window never hangs waiting for notifyReady
    signalReadyWhenPainted();
  }
});

document.getElementById("closeBtn").addEventListener("click", () => {
  if (currentNoteId) window.electronAPI.onDeleteNote(currentNoteId);
});

document.getElementById("noteArea").addEventListener("change", () => {
  const val = document.getElementById("noteArea").value;
  if (currentNoteId) {
    window.electronAPI.onUpdateContent({
      id: currentNoteId,
      content: val,
      colour: colour,
      type: 1,
    });
  }
});

// Current Note Functions

document.getElementById("addBtn").addEventListener("click", () => {
  if (clickTimer !== null) {
    clearTimeout(clickTimer);
    clickTimer = null;
    revealColourButtons(addColour);
  } else {
    clickTimer = setTimeout(() => {
      clickTimer = null;
      switch (type) {
        case 1:
          createTextNote();
          break;
        case 2:
          createDrawNote();
          break;
        case 3:
          createImageNote();
      }
    }, DELAY);
  }
});

addColour.forEach((button) => {
  button.addEventListener("click", (e) => {
    const selectedColor = [...e.target.classList].find((cls) => availableColours.has(cls));
    switch (type) {
      case 1:
        createTextNote(selectedColor);
        break;
      case 2:
        createDrawNote(selectedColor);
        break;
      case 3:
        createImageNote(selectedColor);
    }
  });
});

// Text Note Functions

document.getElementById("textBtn").addEventListener("click", () => {
  if (clickTimer !== null) {
    clearTimeout(clickTimer);
    clickTimer = null;
    revealColourButtons(textColour);
  } else {
    clickTimer = setTimeout(() => {
      clickTimer = null;
      createTextNote();
    }, DELAY);
  }
});

textColour.forEach((button) => {
  button.addEventListener("click", (e) => {
    const selectedColor = [...e.target.classList].find((cls) => availableColours.has(cls));
    createTextNote(selectedColor || colour);
  });
});

function createTextNote(newColour = colour) {
  const val = document.getElementById("noteArea").value;
  window.electronAPI.onCreateNote({ content: val || "Empty note", colour: newColour, type: 1 });
  hideColourButtons();
  closeOverlay();
}

// Draw Note Functions

document.getElementById("drawBtn").addEventListener("click", () => {
  if (clickTimer !== null) {
    clearTimeout(clickTimer);
    clickTimer = null;
    revealColourButtons(drawColour);
  } else {
    clickTimer = setTimeout(() => {
      clickTimer = null;
      createDrawNote();
    }, DELAY);
  }
});

drawColour.forEach((button) => {
  button.addEventListener("click", (e) => {
    const selectedColor = [...e.target.classList].find((cls) => availableColours.has(cls));
    createDrawNote(selectedColor || colour);
  });
});

function createDrawNote(newColour = colour) {
  window.electronAPI.onCreateNote({ content: null, colour: newColour, type: 2, canvas_json: null });
  hideColourButtons();
  closeOverlay();
}

// Paint Button Functions

document.getElementById("paintBtn").addEventListener("click", () => {
  revealColourButtons(paintColour);
});

paintColour.forEach((button) => {
  button.addEventListener("click", (e) => {
    const selectedColor = [...e.target.classList].find((cls) => availableColours.has(cls));
    updateNoteColour(selectedColor || colour);
    closeOverlay();
  });
});

function updateNoteColour(newColour) {
  const val = type == 3 ? imageData : document.getElementById("noteArea").value;
  const nextJson = canvas.toJSON();
  setCanvasJsonData(nextJson);
  if (currentNoteId) {
    window.electronAPI.onUpdateContent({
      id: currentNoteId,
      content: val,
      colour: newColour,
      type: type,
      canvas_json: nextJson,
    });
  }
  colour = newColour;
  document.documentElement.className = "";
  document.documentElement.classList.add(colour);
  closeOverlay();
}

// Image Button Functions

document.getElementById("imageBtn").addEventListener("click", () => {
  if (clickTimer !== null) {
    clearTimeout(clickTimer);
    clickTimer = null;
    revealColourButtons(imageColour);
  } else {
    clickTimer = setTimeout(() => {
      clickTimer = null;
      createImageNote();
    }, DELAY);
  }
});

imageColour.forEach((button) => {
  button.addEventListener("click", (e) => {
    const selectedColor = [...e.target.classList].find((cls) => availableColours.has(cls));
    createImageNote(selectedColor || colour);
  });
});

function createImageNote(newColour = colour) {
  window.electronAPI.onCreateNote({ content: null, colour: newColour, type: 3, canvas_json: null });
  hideColourButtons();
  closeOverlay();
}

// Overlay Functions

document.getElementById("optionBtn").addEventListener("click", () => {
  if (overlay.classList.contains("show")) {
    closeOverlay();
  } else {
    hideColourButtons();
    overlay.classList.add("show");
    document.getElementById("optionBtn").classList.add("animate");
    overlay.style.animation = "fadeIn 0.3s ease forwards";
    setTimeout(() => {
      document.getElementById("optionBtn").classList.remove("animate");
    }, 300);
  }
});

function closeOverlay() {
  if (!overlay.classList.contains("show")) return;
  overlay.style.animation = "fadeOut 0.3s ease forwards";
  document.getElementById("optionBtn").classList.add("animate");
  setTimeout(() => {
    overlay.classList.remove("show");
    document.getElementById("optionBtn").classList.remove("animate");
  }, 300);
}

// Colour Button Functions

function revealColourButtons(buttonClass) {
  const isAlreadyShown = buttonClass[0]?.classList.contains("show");
  if (isAlreadyShown) {
    hideColourButtons(buttonClass);
    return;
  }
  const anyVisible = Array.from(colourButtons).some((btn) =>
    btn.classList.contains("show")
  );
  if (anyVisible) {
    hideColourButtons();
  }
  setTimeout(() => {
    buttonClass.forEach((button) => {
      button.classList.add("show");
      button.style.animation = "popIn 0.15s ease forwards";
    });
  }, anyVisible ? 150 : 0);
}

function hideColourButtons(buttonClass = colourButtons) {
  buttonClass.forEach((button) => {
    if (!button.classList.contains("show")) return;
    button.style.animation = "popOut 0.15s ease forwards";
    setTimeout(() => {
      button.classList.remove("show");
    }, 150);
  });
}