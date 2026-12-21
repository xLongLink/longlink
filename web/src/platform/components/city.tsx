import { useEffect, useRef } from 'react';
import { CityDrawing } from './city-drawing';

/** Draw once and let the browser composite the city while scrolling. */
export function City() {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const context = canvas.current?.getContext('2d');
        if (!context) return;
        const drawing = new CityDrawing(context);
        drawing.draw();
    }, []);
    return (
        <>
            <svg aria-hidden="true" className="absolute size-0">
                <defs>
                    <filter id="city-pencil">
                        <feTurbulence baseFrequency=".11" numOctaves="2" result="noise" />
                        <feDisplacementMap
                            in="SourceGraphic"
                            in2="noise"
                            scale="3.6"
                            xChannelSelector="R"
                            yChannelSelector="G"
                        />
                    </filter>
                </defs>
            </svg>
            <canvas
                ref={canvas}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover [mask-image:linear-gradient(transparent_4%,black_37%,black_80%,transparent),radial-gradient(ellipse_64%_48%_at_bottom_left,transparent_60%,black)] [mask-composite:intersect] max-lg:left-[-64%] max-lg:h-[76%] max-lg:w-[184%] max-lg:[mask-image:linear-gradient(transparent_5%,black_32%,black_75%,transparent)]"
            />
        </>
    );
}
