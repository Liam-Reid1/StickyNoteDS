import { currentNoteId, colour, type } from './notelogic.js';

const dropArea = document.querySelector("#imageContainer");
const fileInput = document.querySelector("#imageInput");
const previewContainer = document.querySelector("#displayContainer");
const clearBtn = document.querySelector("#clearBtn");
const error = document.querySelector(".error");
const allowedImageTypes = ["image/jpeg", "image/gif", "image/png"];
const MAX_RAW_IMAGE_BYTES = 3.5 * 1024 * 1024; // Stays under 5 MB after base64 encoding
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

  if (file.size > MAX_RAW_IMAGE_BYTES) {
    showError("Image must be 3.5 MB or smaller");
    fileInput.value = "";
    return false;
  }

  const reader = new FileReader();
  reader.onload = async function () {
    const previousImage = imageData;
    const nextImage = this.result;
    imageData = nextImage;
    renderImagePreview(imageData, file.name);

    if (currentNoteId) {
      try {
        const res = await window.electronAPI.onUpdateContent({
          id: currentNoteId,
          content: nextImage,
          colour: colour,
          type: 3,
        });
        if (res && res.success === false) {
          imageData = previousImage;
          renderImagePreview(previousImage);
          fileInput.value = "";
          showError(res.error || "Failed to save image");
        }
      } catch (err) {
        imageData = previousImage;
        renderImagePreview(previousImage);
        fileInput.value = "";
        showError(err?.message || "Failed to save image");
      }
    }
  };
  reader.onerror = function () {
    fileInput.value = "";
    showError("Could not read image file");
  };
  reader.readAsDataURL(file);
}

fileInput.addEventListener("change", () => {
  previewFile(fileInput.files);
});

if (clearBtn) {
  clearBtn.addEventListener("click", async () => {
    if (type == 3) {
      const previousImage = imageData;
      imageData = null;
      previewContainer.innerHTML = "";
      fileInput.value = "";
      error.style.display = "none";

      if (currentNoteId) {
        try {
          const res = await window.electronAPI.onUpdateContent({
            id: currentNoteId,
            content: null,
            colour: colour,
            type: 3,
          });
          if (res && res.success === false) {
            imageData = previousImage;
            renderImagePreview(previousImage);
            showError(res.error || "Failed to clear image");
          }
        } catch (err) {
          imageData = previousImage;
          renderImagePreview(previousImage);
          showError(err?.message || "Failed to clear image");
        }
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
