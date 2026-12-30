// These libraries don't come with descriptions of their own.

declare module "butterchurn" {
  type Values = Record<string, number>;
  export type Preset = {
    version?: number;
    baseVals: Values;
    init_eqs_eel: string;
    frame_eqs_eel: string;
    pixel_eqs_eel: string;
    shapes: { baseVals: Values; init_eqs_eel: string; frame_eqs_eel: string }[];
    waves: { baseVals: Values; init_eqs_eel: string; frame_eqs_eel: string; point_eqs_eel: string }[];
    warp: string;
    comp: string;
  };
  export type Visualizer = {
    gl: WebGL2RenderingContext;
    loadPreset(preset: Preset, blendSeconds: number): Promise<void>;
    setRendererSize(width: number, height: number): void;
    render(options: { audioLevels: { timeByteArray: Uint8Array; timeByteArrayL: Uint8Array; timeByteArrayR: Uint8Array } }): void;
    loseGLContext(): void;
    /** Pictures that visuals may use. They're ready once they're in `samplers`. */
    loadExtraImages(images: Record<string, { data: string; width: number; height: number }>): void;
    renderer: {
      image: { samplers: Record<string, WebGLTexture | undefined> };
      audio: { timeArrayL: Int8Array; timeArrayR: Int8Array };
      audioLevels: { val: Float32Array; att: Float32Array; updateAudioLevels(fps: number, frame: number): void };
    };
  };
  const butterchurn: {
    createVisualizer(
      audio: null,
      canvas: HTMLCanvasElement,
      options: { width: number; height: number; onlyUseWASM?: boolean },
    ): Visualizer;
  };
  export default butterchurn;
}

declare module "hlslparser-js" {
  const hlsl: { convertHLSLShader(code: string, main: string): Promise<string> };
  export default hlsl;
}

declare module "milkdrop-preset-utils" {
  type Values = Record<string, number>;
  type Split = {
    presetVersion: number;
    baseVals: Values;
    presetInit: string;
    perFrame: string;
    perVertex: string;
    shapes: { baseVals: Values; init_eqs_str: string; frame_eqs_str: string }[];
    waves: { baseVals: Values; init_eqs_str: string; frame_eqs_str: string; point_eqs_str: string }[];
    warp: string;
    comp: string;
  };
  const milkdrop: { prepareShader(shader: string): string; splitPreset(text: string): Split };
  export default milkdrop;
}
