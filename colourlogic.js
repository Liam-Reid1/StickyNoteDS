const availableColours = new Set([
  "red",
  "coral",
  "orange",
  "peach",
  "yellow",
  "lime",
  "green",
  "mint",
  "cyan",
  "blue",
  "lavender",
  "purple",
  "pink",
  "white",
  "grey",
  "christmas",
  "snow",
  "gingerbread",
  "neo",
  "velvet"
]);

const defaultColours = ['green', 'cyan', 'pink', 'yellow'];
let colourStore = new Set(defaultColours);
let coloursSet = false;

window.electronAPI.onLoadColour((data) => {
  if (Array.isArray(data) && data.length > 0) {
    const filteredData = data.filter(
      (col) => typeof col === 'string' && availableColours.has(col)
    );
    
    colourStore = new Set(filteredData);

    for (const defaultCol of defaultColours) {
      if (colourStore.size >= 4) break;
      colourStore.add(defaultCol);
    }
  }

  if (coloursSet) return;
  coloursSet = true;

  const elements = document.querySelectorAll('.colour-choice');
  const topColours = [...colourStore].slice(0, 4);
  console.log(topColours);

  elements.forEach((element) => {
    const buttons = element.querySelectorAll('.colour-btn');
    buttons.forEach((btn, index) => {
      if (topColours[index]) {
        btn.classList.add(topColours[index]);
      }
    });
  });
});

window.electronAPI.onRequestColour(async (requestPayload) => {
  console.log('Backend requested data with params:', requestPayload);
  
  const dataToReturn = {
    id: currentNoteId,
    colour: colour
  };

  return dataToReturn;
});
