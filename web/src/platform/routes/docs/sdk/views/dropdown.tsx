import { useState } from 'react';
import ViewLayout from './view-layout';
import { Button, Dropdown } from '@/components/longlink';

export default function DropdownPage() {
    return (
        <ViewLayout
            name="Dropdown"
            example={{
                title: 'Display options',
                preview: <DropdownExample />,
                code: `export default function DisplayOptions() {
  const [numbers, setNumbers] = useState(true);
  const [density, setDensity] = useState('comfortable');

  return (
    <Dropdown
      trigger={<Button variant="outline">Display options</Button>}
      items={[
        { type: 'checkbox', label: 'Row numbers', checked: numbers, onCheckedChange: setNumbers },
        {
          type: 'submenu', label: 'Density',
          items: [{
            type: 'radio', label: 'Density', value: density, onValueChange: setDensity,
            options: [
              { label: 'Comfortable', value: 'comfortable' },
              { label: 'Compact', value: 'compact' }
            ]
          }]
        },
        { type: 'separator' },
        {
          label: 'Reset display', icon: 'rotate-ccw',
          onClick: () => {
            setNumbers(true);
            setDensity('comfortable');
          }
        }
      ]}
    />
  );
}`
            }}
        />
    );
}

export function DropdownExample() {
    const [numbers, setNumbers] = useState(true);
    const [density, setDensity] = useState('comfortable');
    return (
        <Dropdown
            trigger={<Button variant="outline">Display options</Button>}
            items={[
                { type: 'checkbox', label: 'Row numbers', checked: numbers, onCheckedChange: setNumbers },
                {
                    type: 'submenu',
                    label: 'Density',
                    items: [
                        {
                            type: 'radio',
                            label: 'Density',
                            value: density,
                            onValueChange: setDensity,
                            options: [
                                { label: 'Comfortable', value: 'comfortable' },
                                { label: 'Compact', value: 'compact' }
                            ]
                        }
                    ]
                },
                { type: 'separator' },
                {
                    label: 'Reset display',
                    icon: 'rotate-ccw',
                    onClick: () => {
                        setNumbers(true);
                        setDensity('comfortable');
                    }
                }
            ]}
        />
    );
}
