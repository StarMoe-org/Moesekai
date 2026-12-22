"use client";
import React, { useState } from "react";
import { withOverrides } from "./cn";

interface CollapseProps {
    open: boolean;
    /** What the toggle names in `aria-controls`. */
    id?: string;
    className?: string;
    /** A function is called only from the first opening on: closed rows of a long list cost nothing. */
    children: React.ReactNode | (() => React.ReactNode);
}

/** A panel that folds out under its toggle. What it held stays mounted, so closing it is as smooth as opening it. */
export function Collapse({ open, id, className, children }: CollapseProps) {
    const [wasOpened, setWasOpened] = useState(open);
    if (open && !wasOpened) setWasOpened(true);
    return (
        <div
            id={id}
            className={withOverrides(
                "grid transition-[grid-template-rows,opacity] duration-300 ease-md3-emphasized-decelerate motion-reduce:transition-none",
                open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                className,
            )}
        >
            {/* The margin and padding cancel out: room for the rings and focus outlines of what lies at the edge. */}
            <div className="-m-1.5 min-h-0 min-w-0 overflow-hidden p-1.5" inert={!open}>
                {(open || wasOpened) && (typeof children === "function" ? children() : children)}
            </div>
        </div>
    );
}
