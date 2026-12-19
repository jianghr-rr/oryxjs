import type { AgentProfile } from "./agent-loader.js";

export class ProfileRegistry {
  private readonly profiles = new Map<string, AgentProfile>();
  register(profile: AgentProfile): void {
    this.profiles.set(profile.name, profile);
  }
  get(name: string): AgentProfile | undefined {
    return this.profiles.get(name);
  }
  has(name: string): boolean {
    return this.profiles.has(name);
  }
  list(): readonly AgentProfile[] {
    return [...this.profiles.values()];
  }
  remove(name: string): boolean {
    return this.profiles.delete(name);
  }
}
