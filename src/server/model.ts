import { OpenAIModel } from "../model/openai";
import type { ModelClient } from "../model/types";

/**
 * The model for `run` and `mini`. Prints why and returns nothing when it cannot be set up. This is
 * the only code that reads the key.
 */
export function createModel(): ModelClient | undefined {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    console.error("OPENAI_API_KEY is not set. Set it in your shell or in the .env file of the Orthrus folder.");
    return;
  }
  try {
    return new OpenAIModel({ apiKey });
  } catch {
    console.error("Could not set up the OpenAI client.");
  }
}
