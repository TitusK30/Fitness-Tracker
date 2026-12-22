// A photo for the Agent (a whiteboard workout, a gym machine): made smaller before it is sent.
// Only a tiny picture is kept in the chat history; the full one is gone when the app closes.
const LONGEST_SIDE_SENT = 1280;
const LONGEST_SIDE_KEPT = 160;

// { photo: { mimeType, data } for the model, thumbnail: "data:image/jpeg..." for the chat }
export async function readPhoto(file) {
  const picture = await loadPicture(file);
  const shrink = (longestSide, quality) => {
    const scale = Math.min(1, longestSide / Math.max(picture.naturalWidth, picture.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.naturalWidth * scale);
    canvas.height = Math.round(picture.naturalHeight * scale);
    canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  };
  return { photo: { mimeType: "image/jpeg", data: shrink(LONGEST_SIDE_SENT, 0.82).split(",")[1] }, thumbnail: shrink(LONGEST_SIDE_KEPT, 0.7) };
}

function loadPicture(file) {
  return new Promise((resolve, reject) => {
    const picture = new Image();
    const address = URL.createObjectURL(file);
    picture.onload = () => { URL.revokeObjectURL(address); resolve(picture); };
    picture.onerror = () => { URL.revokeObjectURL(address); reject(new Error("I can't open that picture.")); };
    picture.src = address;
  });
}
