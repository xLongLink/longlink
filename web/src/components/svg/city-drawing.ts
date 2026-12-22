import { amber } from '@xlonglink/core/brand';
import rough from 'roughjs';
import type { Drawable } from 'roughjs/bin/core';

const blocks = [
    [-1, -3, 'offices'],
    [1, -3, 'houses'],
    [3, -3, 'offices'],
    [0, -2, 'offices'],
    [2, -2, 'houses'],
    [4, -2, 'offices'],
    [-1, -1, 'offices'],
    [1, -1, 'park'],
    [3, -1, 'offices'],
    [0, 0, 'towers'],
    [2, 0, 'towers'],
    [4, 0, 'offices'],
    [-1, 1, 'factory'],
    [1, 1, 'houses'],
    [3, 1, 'park'],
    [0, 2, 'park'],
    [2, 2, 'factory'],
    [4, 2, 'offices'],
    [1, 3, 'park'],
    [3, 3, 'offices'],
    [2, 4, 'houses'],
    [4, 4, 'park']
] as const;

const charcoal = '#030303';
const slope = 0.325;

type Position = [number, number];
type Place = (position: Position, draw: () => void, scale?: number) => void;

function setupCanvas(ctx: CanvasRenderingContext2D) {
    const { canvas } = ctx;
    const width = Math.min(3200, Math.max(1600, Math.ceil(window.innerWidth * window.devicePixelRatio)));
    canvas.width = width;
    canvas.height = Math.round((width * 9) / 16);
    ctx.scale(width / 1600, width / 1600);
    ctx.translate(406, 385);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
}

export class CityDrawing {
    private readonly ctx: CanvasRenderingContext2D;
    private readonly strokes = new Map<string, Drawable>();
    private readonly pen: ReturnType<typeof rough.canvas>;

    public constructor(ctx: CanvasRenderingContext2D) {
        this.ctx = ctx;
        setupCanvas(ctx);
        this.pen = rough.canvas(ctx.canvas, {
            options: {
                strokeWidth: 1.35,
                roughness: 0.45,
                preserveVertices: true,
                disableMultiStroke: true,
                fillStyle: 'solid'
            }
        });
    }

    private path(commands: string, fill?: string) {
        const key = commands + fill;
        let stroke = this.strokes.get(key);
        if (!stroke) {
            stroke = this.pen.generator.path(commands, {
                seed: this.strokes.size + 1,
                fill,
                stroke: fill === amber ? '#ffcc68' : '#bdb9ae'
            });
            this.strokes.set(key, stroke);
        }
        this.pen.draw(stroke);
    }

    private at([offsetX, offsetY]: Position, draw: () => void, scale = 1) {
        this.ctx.save();
        this.ctx.translate(offsetX, offsetY);
        this.ctx.scale(scale, scale);
        draw();
        this.ctx.restore();
    }

    private windowPane(offsetX: number, offsetY: number) {
        this.ctx.rect(offsetX, offsetY, 13, 9);
        this.ctx.moveTo(offsetX + 4, offsetY + 1);
        this.ctx.lineTo(offsetX + 1, offsetY + 6);
        this.ctx.moveTo(offsetX + 8, offsetY + 1);
        this.ctx.lineTo(offsetX + 3, offsetY + 8);
    }

    private windows(size: number, offsetY: number, side: number) {
        this.ctx.globalAlpha = side === 1 ? 0.42 : 0.9;
        this.ctx.beginPath();
        this.ctx.moveTo(0, offsetY - 3);
        this.ctx.lineTo(size, offsetY - 3);
        for (let offsetX = 1; offsetX < size; offsetX += 16) {
            this.windowPane(offsetX, offsetY);
        }
        this.ctx.stroke();
        this.ctx.globalAlpha = 1;
    }

    private floors(floors: number, size: number, side: number) {
        for (let floor = 0; floor < floors; floor += 1) {
            const light = (floor * 13 + floors * 3 + side * 7) % 19;
            const offsetY = -floor * 15 - 12;
            this.windows(size, offsetY, side);
            if (light < 6) this.at([(light % (size / 16)) * 16 + 2, offsetY], () => this.path('M0 0H11V8H0Z', amber));
        }
    }

    private office(floors: number, size = 64) {
        const height = floors * 15 + 7;
        for (const side of [-1, 1]) {
            this.ctx.save();
            this.ctx.transform(side, -slope, 0, 1, 0, 0);
            this.path(`M0 0V${-height}H${size}V0Z`, charcoal);
            this.ctx.strokeStyle = '#bdb9ae';
            this.ctx.lineWidth = 1;
            this.floors(floors, size, side);
            this.ctx.restore();
        }
        this.at(
            [0, -height],
            () => {
                this.path('M-64 -21L0 -42 64 -21 0 0Z', charcoal);
                this.path('M-54 -21L0 -38 54 -21 0 -4Z');
                this.path('M-24 -20v-8l19 -6 22 7v8l-19 6Z', charcoal);
                this.path('M-24 -28l22 7 19 -6M-2 -21v8');
            },
            size / 64
        );
    }

    private house(lit: boolean) {
        this.path('M-54 -22V-54L12 -32V0Z M12 0V-32L33 -61 54 -46V-14Z', charcoal);
        this.path('M-57 -54L-33 -83 33 -61 9 -32Z', charcoal);
        this.path('M33 -61L57 -44M-54 -50L12 -28M-33 -79L30 -58M-9 -63L-27 -44M-3 -61L-22 -42');
        this.path('M-40 -37l9 3v11l-9 -3Z', lit ? amber : charcoal);
        this.path('M-23 -31l9 3v11l-9 -3ZM-6 -26l9 3v11l-9 -3ZM24 -4v-21l12 -4v21M31 -40l6 -2v6l-6 2Z');
    }

    private readonly factory = () => {
        this.path('M-87 -78L-82 -203H-68L-63 -78Z', charcoal);
        this.path('M-83 -189H-67V-180H-83Z', amber);
        this.path('M0 0L111 -36V-86L0 -50Z', charcoal);
        for (const index of [2, 1, 0]) {
            this.at([-42 * index, -42 * index * slope], () => {
                this.path('M-42 -63.65L69 -99.65 111 -104 0 -68Z', charcoal);
                this.path('M0 -68L111 -104V-86L0 -50Z', charcoal);
                this.path('M0 -64L111 -100M0 -54L111 -90');
                this.path('M-42 -13.65V-63.65L0 -68V0Z', charcoal);
                this.ctx.transform(1, slope, 0, 1, 0, 0);
                this.path('M-35 -39H-7V-18H-35ZM-21 -39V-18M-35 -29H-7M-32 -32l4 -5M-17 -23l3 -4');
            });
        }
        this.path('M18 -6V-38L54 -50V-18M62 -51L99 -63V-42L62 -30Z');
        this.path('M65 -49L96 -59V-45L65 -35Z', amber);
        this.ctx.strokeStyle = charcoal;
        this.ctx.stroke(new Path2D('M74 -52V-38M86 -56V-42'));
    };

    private readonly tree = () => {
        this.path(
            'M-3 -12Q-16 -16 -11 -24Q-17 -33 -9 -36Q-8 -48 1 -46Q10 -47 9 -36Q17 -31 11 -24Q15 -15 3 -12Z',
            charcoal
        );
        this.path('M0 0V-37M0 -14L9 -28M0 -23L-6 -30M-6 -1L13 2');
    };

    private readonly fountain = () => {
        this.path('M-33 0C-33 -14 33 -14 33 0V6C33 20 -33 20 -33 6Z', charcoal);
        this.path('M-33 0C-33 14 33 14 33 0M-26 2Q-22 -3 -12 -3M12 4L22 2');
        this.path('M-5 1L-3 -13H3L5 1Q0 4 -5 1ZM-13 -16Q0 -19 13 -16Q0 -5 -13 -16Z', charcoal);
        this.path('M0 -17Q-5 -39 -15 -26M1 -17Q8 -35 16 -24M-17 -22L-18 -18M18 -19L19 -15M0 -23V-34');
    };

    private readonly bench = () => {
        this.path('M-16 -5V0M13 4V9M-19 -17L12 -7V1L-19 -9ZM-19 -9L-26 -7 5 3 12 1Z', charcoal);
        this.path('M-19 -13L12 -3');
    };

    private parkPaths() {
        this.ctx.globalAlpha = 0.42;
        this.path(
            'M-140 -40C-90 -24 -91 -5 -56 0C-90 12 -124 14 -143 39M-124 46C-104 22 -68 23 -38 14Q0 27 38 14C81 17 85 33 121 46'
        );
        this.path(
            'M140 40C98 25 104 6 56 0C90 -12 124 -14 143 -39M124 -46C104 -22 68 -23 38 -14Q0 -27 -38 -14C-74 -18 -72 -34 -121 -46'
        );
        this.path(
            'M-167 7l-6 -5m6 5l2 -7M-120 0l4 -5M-45 42l-4 -6m4 6l4 -4M30 51l4 -6M76 -34l4 -5M138 7l-3 -6m3 6l5 -5M173 -8l3 -5'
        );
        this.ctx.globalAlpha = 1;
    }

    private park(place: Place, row: number) {
        if (row > 0 && row < 3) this.ctx.scale(-1, 1);
        this.parkPaths();
        place([0, 0], this.fountain);
        place([-73, -10], this.bench);
        place([67, 53], this.bench);
        for (const [east, south, scale] of [
            [-111, -62, 0.9],
            [-78, -63, 1.2],
            [-67, -91, 0.75],
            [-103, 78, 0.8],
            [-75, 75, 1.15],
            [-50, 77, 0.7],
            [54, -94, 1],
            [96, -85, 0.82],
            [88, 36, 0.8],
            [110, 29, 1],
            [50, 110, 0.65]
        ] as const)
            place([east, south], this.tree, scale);
    }

    private offices(place: Place, tall: boolean) {
        if (tall) place([-38, -38], () => this.office(10, 48));
        place([-32, 108], () => this.office(tall ? 14 : 7, tall ? 80 : 64));
        place([98, -38], () => this.office(tall ? 9 : 5));
        place([94, 94], () => this.office(tall ? 5 : 3, 48));
    }

    private buildings(kind: (typeof blocks)[number][2], row: number, place: Place) {
        if (kind === 'houses') {
            for (const east of [-16, 102]) {
                for (const south of [-62, 26, 114])
                    place([east, south], () => this.at([-12, 0], () => this.house(south !== 26)));
            }
        } else if (kind === 'factory') {
            place([83, 74], this.factory, 1.2);
        } else if (kind === 'park') {
            this.park(place, row);
        } else this.offices(place, kind === 'towers');
    }

    private block(kind: (typeof blocks)[number][2], row: number) {
        const lots: { offsetX: number; offsetY: number; draw: () => void; scale: number }[] = [];
        function place([east, south]: Position, draw: () => void, scale = 1) {
            lots.push({ offsetX: east - south, offsetY: (east + south) * slope, draw, scale });
        }
        this.buildings(kind, row, place);
        for (let index = -100; index <= 100; index += 40) {
            if (kind === 'factory') place([index, -114], this.tree);
            if (kind !== 'houses' && kind !== 'park') place([119, index], this.tree, 0.78);
        }
        lots.sort((left, right) => left.offsetY - right.offsetY);
        for (const lot of lots) this.at([lot.offsetX, lot.offsetY], lot.draw, lot.scale);
    }

    public draw() {
        for (const [col, row] of blocks) {
            this.at([col * 320, row * 104], () => {
                this.ctx.globalAlpha = 0.36;
                this.path('M-264 0L0 -85.8 264 0 0 85.8Z M-276 0L0 -89.7 276 0 0 89.7Z');
                this.ctx.setLineDash([14, 14]);
                this.path('M-290 9.75L-30 94.25M30 94.25L290 9.75');
            });
        }
        for (const [col, row, kind] of blocks) this.at([col * 320, row * 104], () => this.block(kind, row));
        if ('filter' in this.ctx) {
            this.ctx.resetTransform();
            this.ctx.globalCompositeOperation = 'copy';
            this.ctx.filter = 'url(#city-pencil)';
            this.ctx.drawImage(this.ctx.canvas, 0, 0);
        }
    }
}
