/**
 * Eye Level — minimal ambient declarations for the slice of the Lens Studio
 * 5.25 scripting API that SafeGuidanceController.ts touches.
 *
 * ⚠ These are OUR reading of the public Lens Studio docs and examples — they are
 * NOT the official Lens Studio typings, and Lens Studio 5.25 has never compiled
 * this folder. They exist so the controller's shape is written down (and so a
 * future tsc pass can check it once real typings are available). Treat every
 * signature below as unverified until the first Lens Studio build.
 *
 * See ../README.md → "Unknown SDK constraints".
 */

/** Decorator: marks a class as a ScriptComponent (Lens Studio injects this). */
declare function component<T>(target: T): T;
/** Decorator: marks a field as an @input binding (Lens Studio injects this). */
declare function input(target: object, propertyKey: string): void;

/** Scene time in seconds — multiply by 1000 for milliseconds. */
declare function getTime(): number;

/** Lens Studio log line. */
declare function print(message: string): void;

declare class vec3 {
  x: number;
  y: number;
  z: number;
  constructor(x: number, y: number, z: number);
  static up(): vec3;
}

declare class SceneObject {
  name: string;
  enabled: boolean;
}

declare class Text {
  text: string;
}

declare class ScriptComponentEvent {
  bind(callback: () => void): void;
}

declare class BaseScriptComponent {
  getSceneObject(): SceneObject;
  createEvent(eventType: "UpdateEvent" | "OnAwakeEvent" | "OnDestroyEvent"): ScriptComponentEvent;
}
