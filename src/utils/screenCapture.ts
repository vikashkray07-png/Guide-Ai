export interface CapturedFrame {
  base64: string;
  mimeType: string;
  dataUrl: string;
}

export function captureVideoFrame(video: HTMLVideoElement | null): CapturedFrame | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const maxWidth = 1280;
  const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
  const width = Math.round(video.videoWidth * scale);
  const height = Math.round(video.videoHeight * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
  const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");

  return {
    base64,
    mimeType: "image/jpeg",
    dataUrl,
  };
}

export function renderTextSceneToImage(
  title: string,
  subtitle: string,
  body: string,
  isDark: boolean
): CapturedFrame | null {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 560;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = isDark ? "#0f172a" : "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = isDark ? "#1e293b" : "#f1f5f9";
  ctx.fillRect(0, 0, canvas.width, 84);

  ctx.fillStyle = isDark ? "#94a3b8" : "#64748b";
  ctx.font = "500 16px sans-serif";
  ctx.fillText(subtitle, 36, 32);

  ctx.fillStyle = isDark ? "#f8fafc" : "#0f172a";
  ctx.font = "700 24px sans-serif";
  ctx.fillText(title, 36, 64);

  ctx.fillStyle = isDark ? "#e2e8f0" : "#1e293b";
  ctx.font = "400 18px sans-serif";

  const maxWidth = canvas.width - 72;
  let y = 128;
  const lineHeight = 28;
  const paragraphs = body.split("\n");

  for (const para of paragraphs) {
    if (!para.trim()) {
      y += 14;
      continue;
    }
    const words = para.split(" ");
    let line = "";
    for (const word of words) {
      const testLine = line ? `${line} ${word}` : word;
      if (ctx.measureText(testLine).width > maxWidth && line) {
        ctx.fillText(line, 36, y);
        line = word;
        y += lineHeight;
      } else {
        line = testLine;
      }
      if (y > canvas.height - 32) break;
    }
    if (line && y <= canvas.height - 32) {
      ctx.fillText(line, 36, y);
      y += lineHeight;
    }
    if (y > canvas.height - 32) break;
  }

  const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
  const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
  return {
    base64,
    mimeType: "image/jpeg",
    dataUrl,
  };
}

export function resizeImageFile(file: File): Promise<CapturedFrame> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const maxDim = 1280;
        const scale =
          Math.max(img.width, img.height) > maxDim
            ? maxDim / Math.max(img.width, img.height)
            : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
        const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
        resolve({
          base64,
          mimeType: "image/jpeg",
          dataUrl,
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
