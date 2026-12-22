/** A score in which only the digits that changed move: up into place when it rose, down when it fell. */
export default function ScoreDigits({ score, delta, format }: { score: number; delta: number; format: (value: number) => string }) {
    const text = format(score);
    if (delta === 0) return <>{text}</>;
    const before = format(score - delta);
    // Another number of digits: nothing lines up any more, so it moves as a whole.
    const parts = before.length === text.length ? [...text] : [text];
    return (
        <>
            <span className="sr-only">{text}</span>
            <span aria-hidden="true">
                {parts.map((part, index) => part === before[index]
                    ? <span key={index}>{part}</span>
                    : <span key={`${index} ${score}`} className="digit-in" style={{ "--digit-from": delta > 0 ? "0.2em" : "-0.2em" } as React.CSSProperties}>{part}</span>)}
            </span>
        </>
    );
}
