type Props = {
  label: string;
  left: number;
  onUndo: () => void;
};

export function UndoBar({ label, left, onUndo }: Props) {
  return (
    <div className="undo-bar" role="status">
      <div className="undo-track" style={{ width: `${(left / 5) * 100}%` }} />
      <span className="undo-text">
        <svg className="undo-check" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.5" />
          <path d="M5.8 10.4 8.7 13 14.2 7.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        방금 {label}을 저장했습니다. {left}초
      </span>
      <button type="button" onClick={onUndo}>
        되돌리기
      </button>
    </div>
  );
}
