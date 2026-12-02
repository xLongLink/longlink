import { Boxes, Building2, CreditCard, Users } from 'lucide-react';

export const organizationSettings = {
    organization: { id: 'general', label: 'Organization', icon: Building2 },
    billing: { id: 'usage', label: 'Billing', icon: CreditCard },
    people: { id: 'members', label: 'People', icon: Users },
    solutions: { id: 'solutions', label: 'Solutions', icon: Boxes }
} as const;
