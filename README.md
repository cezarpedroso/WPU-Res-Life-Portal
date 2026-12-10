# Eltse Hall residence-life tools

Eltse Hall is a responsive residence-life application for night-duty scheduling, resident room management, dorm checks, photographs, and PDF reporting. It uses an ASP.NET Core API, EF Core, and a React/TypeScript interface designed for phones and desktops.

## Resident spreadsheet analysis

The administrator roster upload sends populated spreadsheet cells to OpenRouter, which extracts resident names, room assignments, and activities. The server validates the extracted rows against Eltse rooms and shows a preview before applying changes. A preview is held in server memory for 15 minutes; analyze the file again if it expires or the server restarts.

For local development, configure the API key with .NET user secrets:

```powershell
dotnet user-secrets set "OpenRouter:ApiKey" "YOUR_KEY" --project src/RaDuty.Api/RaDuty.Api.csproj
```

For deployment, set the `OpenRouter__ApiKey` environment variable. The default model is `openai/gpt-4o-mini`; change it with `OpenRouter__Model` if needed. The API key stays on the server and must not be placed in the web app's `VITE_` variables. OpenRouter and the selected model provider receive the spreadsheet cell contents during analysis.

