export type BloomLevel =
  | "remember"
  | "understand"
  | "apply"
  | "analyze"
  | "evaluate"
  | "create";

export interface ResearchSource {
  title: string;
  url: string;
}

export interface VerifiedVideo {
  videoId: string;
  title: string;
  author: string;
  url: string;
  thumbnailUrl: string;
}

export interface VisualExplainerNode {
  id: string;
  label: string;
  sublabel?: string;
  col: number;
  row: number;
}

export interface VisualExplainerEdge {
  from: string;
  to: string;
  label?: string;
}

export interface VisualExplainerStep {
  caption: string;
  activeNodeIds: string[];
  activeEdgeIndices?: number[];
}

export interface VisualExplainer {
  title: string;
  nodes: VisualExplainerNode[];
  edges: VisualExplainerEdge[];
  steps: VisualExplainerStep[];
}

export interface NarrationCue {
  slide: number;
  text: string;
  pauseMs?: number;
}

export interface LessonNarration {
  voice?: string;
  affect?: string;
  cues: NarrationCue[];
}

export interface MediaAsset {
  kind: "youtube" | "manim-spec" | "diagram-svg" | "image";
  title: string;
  url?: string;
  alt?: string;
  sceneSpec?: string;
}

export interface WorkedExercise {
  prompt: string;
  hint: string;
  workedAnswer: string;
}

export interface Lesson {
  id: string;
  title: string;
  tldr: string;
  keyPoints: string[];
  body: string;
  narration: LessonNarration;
  media?: MediaAsset[];
  exercise?: WorkedExercise;
}

export interface QuizItem {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  bloomLevel: BloomLevel;
  confidenceCalibration?: boolean;
}

export interface Flashcard {
  front: string;
  back: string;
}

export interface CourseModule {
  id: string;
  title: string;
  bloomLevel: BloomLevel;
  tldr: string;
  keyPoints: string[];
  researchSources?: ResearchSource[];
  visualExplainer?: VisualExplainer;
  videos?: VerifiedVideo[];
  lessons: Lesson[];
  quiz: QuizItem[];
  flashcards: Flashcard[];
}

export interface CourseProvenance {
  modelsUsed: string[];
  generatedAt: string;
  singleModelFallback: boolean;
  crossModelReviewed?: boolean;
  criticModel?: string;
}

export interface CourseIR {
  schemaVersion: "1.0.0";
  id: string;
  topic: string;
  title: string;
  subtitle: string;
  packId: string;
  seed: number;
  audience?: string;
  estimatedMinutes?: number;
  provenance?: CourseProvenance;
  modules: CourseModule[];
}
