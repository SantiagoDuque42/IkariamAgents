export class ToolError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}
