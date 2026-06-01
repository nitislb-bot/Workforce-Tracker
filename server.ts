import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ limit: '10mb', extended: true }));

  // Gemini API Initialization
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });

  // API route for project analysis
  app.post("/api/analyze-project", async (req, res) => {
    try {
      const { project, feedback, isTaskSpecific, supplementaryInfo } = req.body;
      
      const role = isTaskSpecific ? "senior performance & safety analyst" : "senior project manager";
      
      const promptText = isTaskSpecific 
        ? `
        You are a ${role}. Perform a deep KPI and safety audit for the following task ticket.
        
        TASK TICKET DATA:
        - Job: ${project.title}
        - Assigned To: ${project.assignedTo}
        - Company: ${project.company}
        - Status: ${project.status}
        - Priority: ${project.priority}
        - Schedule: ${project.date} (Goal: ${project.endTime || 'N/A'})
        - Execution: ${project.completedAt ? `Completed at ${project.completedAt}` : 'In Progress'}
        - Steps Summary: ${JSON.stringify((project.steps || []).map((s: any) => ({ t: s.title, s: s.status })))}
        - Checklist Items: ${JSON.stringify(project.checklist || [])}
        
        9 LIFE SAVING RULES (CRITICAL AUDIT BOUNDARY):
        1. Work Authorization (Valid permits required)
        2. Energy Isolation (LOTO must be verified)
        3. Confined Space Entry (Gas testing/entry logs)
        4. Working at Height (100% tie-off)
        5. Line of Fire (Safe positioning/barricades)
        6. Safe Mechanical Lifting (Rigging checks/exclusion zones)
        7. Hot Work (Fire watch/blankets)
        8. Driving Safety (Seatbelts/speed/journey plan)
        9. Bypassing Safety Controls (Strictly prohibited)

        WORKER FEEDBACK & HSE OBSERVATIONS:
        ${JSON.stringify(feedback || [])}
        
        Generate a report in Markdown with these EXACT sections:
        
        ### 🚨 KEY FOCUS (CRITICAL HIGHLIGHTS)
        (Identify 2-3 most critical points that the supervisor MUST focus on immediately)

        ### 📊 TASK KPI SCORECARD
        (Analyze time compliance, step completion rate, and overall execution quality)

        ### 🛡️ SAFETY & LIFE SAVING RULES AUDIT
        (Cross-reference task execution against the 9 Life Saving Rules. Mention specifically which rules apply to this task and if they were followed/violated)

        ### 🔧 SUPPLEMENTARY DOCUMENT ANALYSIS
        (Synthesize information from the attached file/document to provide context)

        ### 💡 RECOMMENDED ACTIONS
        (Provide 3 actionable steps for the supervisor and 2 for the worker)

        Note: Focus strictly on SBS team transportation. Transportation of Client employees is excluded.
      `
        : `
        You are a senior project manager. Analyze the following project.
        - Title: ${project.title}
        - Status: ${project.status}
        - Steps: ${JSON.stringify(project.steps || [])}
        - Feedback: ${JSON.stringify(feedback || [])}
        
        Provide a concise KPI summary of Execution, Quality & Safety, and Next Actions.
        Focus only on SBS team transportation. Format in Markdown.
      `;

      const contents: any[] = [{ text: promptText }];

      if (supplementaryInfo && supplementaryInfo.data) {
        try {
          // data is "data:application/pdf;base64,....."
          const [header, base64Data] = supplementaryInfo.data.split(',');
          const mimeType = header.split(':')[1].split(';')[0];
          
          contents.push({
            inlineData: {
              mimeType: mimeType,
              data: base64Data
            }
          });
        } catch (e) {
          console.warn("Could not process supplementary file", e);
        }
      }

      const result = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: { parts: contents },
      });

      if (!result.text) {
        throw new Error("No response from Gemini");
      }

      res.json({ analysis: result.text });
    } catch (error: any) {
      console.error("Gemini Error:", error);
      res.status(500).json({ 
        error: error.message || "Failed to analyze project",
        detail: error.stack
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
