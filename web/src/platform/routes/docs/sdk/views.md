---
description: Build interfaces with LongLink Views and components.
updated: '2026-10-02'
---

Create a `.jsx` file for each interface. Export a React component as its default export.
LongLink provides components, hooks, fragments, queries and scoped requests without imports or a `React.` prefix.
Your Python Solution needs no frontend build.

`items/[item].jsx`

```jsx
/** @param {ViewProps} props */
export default function Item({ params }) {
    const [item] = useApi(`/api/items/${params.item}`);

    return <Heading>{item.name}</Heading>;
}
```

## Navigation and downloads

Use `<Link href="/reports">Reports</Link>` to navigate within the Solution.
External HTTP(S) links open in a new tab after user activation, without an opener or referrer.

Use `<Link href="/exports/report" download="report.csv">Report</Link>` to download a Solution attachment without opening it in the View.
