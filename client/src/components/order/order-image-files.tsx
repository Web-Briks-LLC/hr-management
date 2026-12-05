'use client';

import { useRef, useState } from 'react';
import { ImageIcon, UploadCloud, X } from 'lucide-react';
import { useDropzone } from 'react-dropzone';
import { Button } from '@/components/ui/button';
import { isImageFile } from '@/lib/image-file';
import { cn } from '@/lib/utils';

interface OrderImageFilesProps {
    id: string;
    names: string[];
    onChange: (names: string[]) => void;
    error?: string;
}

export function OrderImageFiles({ id, names, onChange, error }: OrderImageFilesProps) {
    const chooseButton = useRef<HTMLButtonElement>(null);
    const [notice, setNotice] = useState('');
    const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
        noClick: true,
        noKeyboard: true,
        onDrop: (files) => {
            const added = new Set(names);
            let unsupported = 0;
            let duplicates = 0;
            for (const file of files) {
                if (!isImageFile(file)) unsupported++;
                else if (added.has(file.name)) duplicates++;
                else added.add(file.name);
            }
            setNotice([
                unsupported ? `${unsupported.toLocaleString('bn-BD')}টি ফাইলের ধরন গ্রহণযোগ্য নয়, তাই সেগুলো বাদ গেছে।` : '',
                duplicates ? `${duplicates.toLocaleString('bn-BD')}টি ফাইলের নাম আগেই যোগ করা হয়েছে, তাই আবার নেওয়া হয়নি।` : '',
            ].filter(Boolean).join(' '));
            if (added.size > names.length) onChange(Array.from(added));
        },
    });

    return (
        <section aria-labelledby={`${id}-title`} className="space-y-2.5">
            <h3 id={`${id}-title`} className="text-sm font-medium">
                Order images <span className="font-normal text-muted-foreground">(optional)</span>
            </h3>
            <div {...getRootProps({
                className: cn(
                    'flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-input bg-muted/40 px-3 py-4 text-center transition-colors',
                    isDragActive && 'border-primary bg-primary/10',
                ),
            })}>
                <input {...getInputProps({
                    id,
                    accept: 'image/*,.jfif,.psd,.psb,.ai,.eps,.dng,.cr2,.nef,.arw,.heic,.heif',
                })} />
                <div className="rounded-lg bg-primary/10 p-2 text-primary">
                    <UploadCloud aria-hidden="true" className="size-5" />
                </div>
                <p className="text-sm font-medium">
                    {isDragActive ? 'Release to add your images' : 'Drag and drop image files here'}
                </p>
                <Button
                    ref={chooseButton}
                    type="button"
                    variant="outline"
                    aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
                    onClick={open}
                >
                    {names.length ? 'Add more images' : 'Choose images'}
                </Button>
                <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                    We save only filenames. Use the same names and extensions in Production.
                </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3">
                <p role="status" className="text-sm text-muted-foreground">
                    {names.length
                        ? `${names.length.toLocaleString('bn-BD')}টি ছবি বাছাই করা হয়েছে।`
                        : 'You can add images later by selecting this order in Production.'}
                </p>
                {names.length > 0 && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => {
                        onChange([]);
                        setNotice('');
                        chooseButton.current?.focus();
                    }}>
                        Clear all
                    </Button>
                )}
            </div>
            {notice && <p role="status" lang="bn" className="text-sm [overflow-wrap:anywhere] leading-relaxed text-status-warning-foreground">{notice}</p>}
            {error && <p id={`${id}-error`} role="alert" lang="bn" className="text-sm text-destructive">{error}</p>}
            {names.length > 0 && (
                <ul aria-label="Selected image filenames" className="max-h-36 divide-y overflow-y-auto rounded-lg border bg-card px-2">
                    {names.map((name) => (
                        <li key={name} className="flex items-center gap-2 py-1.5">
                            <ImageIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 break-all text-sm">{name}</span>
                            <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-8 shrink-0"
                                aria-label={`Remove ${name}`}
                                onClick={(event) => {
                                    const row = event.currentTarget.closest('li');
                                    const nextButton = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector('button');
                                    onChange(names.filter((selected) => selected !== name));
                                    setNotice('');
                                    (nextButton ?? chooseButton.current)?.focus();
                                }}
                            >
                                <X aria-hidden="true" className="size-4" />
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
