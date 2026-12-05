import { Button } from '@/components/ui/button';

export function WorkflowLoadError({ message, retry }: { message: string; retry: () => void }) {
    return (
        <div role="alert" lang="bn" className="flex flex-wrap items-center gap-3 p-4 text-sm text-destructive">
            {message}
            <Button type="button" variant="outline" size="sm" onClick={retry}>
                আবার চেষ্টা করুন
            </Button>
        </div>
    );
}
