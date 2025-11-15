// src/app/api/convert/route.js
import { NextResponse } from 'next/server';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
// formidable and fs are no longer needed for file parsing
// import formidable from 'formidable';
// import { promises as fs } from 'fs';
// path might still be useful for other operations if you store files, but not for direct read
// import path from 'path';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// Initialize Google Generative AI
const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);

// IMPORTANT: No longer need bodyParser: false when using req.formData()
// export const config = {
//   api: {
//     bodyParser: false,
//   },
// };

export async function POST(req) { // 'req' here is a Web Request object
  if (!GEMINI_API_KEY) {
    return NextResponse.json(
      { error: 'Gemini API key is not configured. Please check your environment variables.' },
      { status: 500 }
    );
  }

  let imageFile = null;
  try {
    // Directly parse the FormData from the Request object
    const formData = await req.formData();
    // 'image' is the name of the file input field from your client-side form
    imageFile = formData.get('image');

    if (!imageFile) {
      return NextResponse.json(
        { error: 'No image file uploaded or the uploaded file is invalid.' },
        { status: 400 }
      );
    }

    // You might want to add a size check here manually since formidable isn't doing it
    const MAX_FILE_SIZE = 7 * 1024 * 1024; // 7 MB limit for Gemini 1.5 Flash/Pro, 5MB is a safer general limit
    if (imageFile.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: `File size exceeds the limit of ${MAX_FILE_SIZE / (1024 * 1024)}MB.` },
        { status: 400 }
      );
    }

    // Convert the File object (Blob) to a Buffer
    const imageData = Buffer.from(await imageFile.arrayBuffer());
    const mimeType = imageFile.type || 'image/png'; // Use imageFile.type

    // Convert the image data to base64 format for Gemini API
    const base64Image = imageData.toString('base64');

    // --- Step 1: Send image to Gemini for handwriting recognition ---
    // Change the model name to "gemini-2.0-flash" or "gemini-1.5-flash" / "gemini-1.5-pro"
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" }); 

    const prompt = "Transcribe the handwriting in this image into clear, readable text. If there are multiple lines, preserve the line breaks.";

    const result = await model.generateContent([
      prompt,
      {
        inlineData: {
          data: base64Image,
          mimeType: mimeType,
        },
      },
    ]);

    const response = await result.response;
    const recognizedText = response.text();

    if (!recognizedText || recognizedText.trim() === "") {
        return NextResponse.json(
            { error: 'No text recognized from the handwriting. Please try a clearer image or ensure it contains legible handwriting.' },
            { status: 400 }
        );
    }

    // --- Step 2: Generate PDF from the recognized text ---
    const pdfDoc = await PDFDocument.create();
    let page = pdfDoc.addPage();

    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontSize = 12;
    const textColor = rgb(0, 0, 0);

    const textLines = recognizedText.split('\n');
    let y = page.getHeight() - 50;

    for (const line of textLines) {
      page.drawText(line, {
        x: 50,
        y: y,
        font: font,
        size: fontSize,
        color: textColor,
      });
      y -= fontSize + 5;
      if (y < 50) {
        page = pdfDoc.addPage();
        y = page.getHeight() - 50;
      }
    }

    const pdfBytes = await pdfDoc.save();

    // No temporary file to unlink as it's processed in memory
    // await fs.unlink(filePath);

    return new NextResponse(pdfBytes, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="handwriting.pdf"',
      },
    });
  } catch (error) {
    console.error('Error in conversion process:', error);
    // No temporary file cleanup needed when using req.formData() as files are in memory.
    return NextResponse.json(
      { error: error.message || 'An internal server error occurred during the conversion process.' },
      { status: 500 }
    );
  }
}

export const dynamic = 'force-dynamic'; // Still good to keep this for Vercel
