export type SelectionShape = 'rect' | 'rounded-rect' | 'circle';

export type WindowPosition = 'top' | 'free';

export interface Orientation {
  horizontalFlip: boolean;
  verticalFlip: boolean;
}

export type ActiveMenu = 'selection' | 'position' | 'orientation' | 'opacity' | 'close' | null;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MirrorWindow {
  id: string;
  selectionShape: SelectionShape;
  position: WindowPosition;
  orientation: Orientation;
  opacity: number;
  cropRect: Rect;
  mirrorSize: { width: number; height: number };
}

export interface AppState {
  windows: MirrorWindow[];
  activeWindowId: string | null;
  isMinimized: boolean;
  isSelecting: boolean;
  isCapturing: boolean;
  currentSelectionShape: SelectionShape;
}
