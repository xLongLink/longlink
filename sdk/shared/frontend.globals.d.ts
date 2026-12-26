// Generated SDK declarations. Do not edit this local copy.
// Editor declarations only. The shared frontend supplies these APIs at runtime.

type ViewNode = React.JSX.Element | string | number | boolean | null | undefined | ViewNode[];
type ViewComponent<P> = (props: P & { children?: ViewNode }) => React.JSX.Element;
interface ViewProps {
    params: Readonly<Record<string, string>>;
}
type ViewJson = Exclude<ViewData, Blob>;
type Spacing = 0 | 0.5 | 1 | 1.5 | 2 | 3 | 4 | 5 | 6 | 8 | 10;

/** @category Action @group Button */
type ViewMouseEvent = Omit<MouseEvent, 'currentTarget'> & { currentTarget: HTMLElement; nativeEvent: MouseEvent };

/** @category Runtime */
namespace React {
    namespace JSX {
        type Element = NativeFrontend.FrontendElement;
        type ElementType = NativeFrontend.FrontendElementType | typeof Text | typeof Image | typeof Map;
        // These components share names with standard browser globals.
        type LibraryManagedAttributes<Component, Props> = Component extends typeof Text
            ? Parameters<typeof NativeFrontend.Text>[0]
            : Component extends typeof Image
              ? Parameters<typeof NativeFrontend.Image>[0]
              : Component extends typeof Map
                ? Parameters<typeof NativeFrontend.Map>[0]
                : Props;

        interface ElementChildrenAttribute {
            children: unknown;
        }

        type IntrinsicElements = Record<string, Record<string, unknown>>;
    }
}
