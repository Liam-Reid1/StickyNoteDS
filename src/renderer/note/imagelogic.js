import { currentNoteId, colour, type } from './notelogic.js';

const dropArea = document.querySelector("#imageContainer");
const fileInput = document.querySelector("#imageInput");
const previewContainer = document.querySelector("#displayContainer");
const clearBtn = document.querySelector("#clearBtn");
const error = document.querySelector(".error");
const allowedImageTypes = ["image/jpeg", "image/gif", "image/png"];
let errorTimeoutId;

export let imageData = null;

export function setImageData(data) {
  imageData = data || null;
  renderImagePreview(imageData);
}

export function renderImagePreview(src, fileName = "") {
  previewContainer.innerHTML = "";
  if (!src) return;

  const image = new Image();
  image.src = src;
  image.alt = fileName || "Note image";

  const imageContainer = document.createElement("div");
  imageContainer.className = "image-container";
  imageContainer.appendChild(image);

  previewContainer.appendChild(imageContainer);
}

function showError(message) {
  error.style.display = "block";
  error.textContent = message;
  clearTimeout(errorTimeoutId);
  errorTimeoutId = setTimeout(() => {
    error.style.display = "none";
  }, 5000);
}

function previewFile(files) {
  if (!files || files.length === 0) return;

  error.style.display = "none";
  clearTimeout(errorTimeoutId);

  const file = files[0];
  if (!allowedImageTypes.includes(file.type)) {
    showError("Only .jpg, .png, .gif files are allowed");
    fileInput.value = "";
    return false;
  }

  const reader = new FileReader();
  reader.onload = function () {
    imageData = this.result;
    renderImagePreview(imageData, file.name);

    if (currentNoteId) {
      window.electronAPI.onUpdateContent({
        id: currentNoteId,
        content: imageData,
        colour: colour,
        type: 3,
      });
    }
  };
  reader.readAsDataURL(file);
}

fileInput.addEventListener("change", () => {
  previewFile(fileInput.files);
});

if (clearBtn) {
  clearBtn.addEventListener("click", () => {
    if (type == 3) {
      imageData = null;
      previewContainer.innerHTML = "";
      fileInput.value = "";
      error.style.display = "none";

      if (currentNoteId) {
        window.electronAPI.onUpdateContent({
          id: currentNoteId,
          content: null,
          colour: colour,
          type: 3,
        });
      }
    }
  });
}

["dragenter", "dragover"].forEach((eventName) => {
  dropArea.addEventListener(eventName, (ev) => {
    ev.preventDefault();
    dropArea.classList.add("highlight");
  });
});

dropArea.addEventListener("dragleave", (ev) => {
  ev.preventDefault();
  if (!dropArea.contains(ev.relatedTarget)) {
    dropArea.classList.remove("highlight");
  }
});

dropArea.addEventListener("drop", (ev) => {
  ev.preventDefault();
  dropArea.classList.remove("highlight");
  if (ev.dataTransfer && ev.dataTransfer.files.length > 0) {
    previewFile(ev.dataTransfer.files);
  }
});
