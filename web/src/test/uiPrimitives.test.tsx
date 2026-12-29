import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/ui/Card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/Dialog';
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '../components/ui/Drawer';
import { EmptyState } from '../components/ui/EmptyState';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/Select';
import { Skeleton } from '../components/ui/Skeleton';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../components/ui/Tooltip';
import { fa } from '../i18n/fa';
import { cn } from '../lib/cn';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {
        return undefined;
      }
      unobserve() {
        return undefined;
      }
      disconnect() {
        return undefined;
      }
    };
  }

  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => undefined;
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => undefined;
  }
});

describe('cn helper', () => {
  it('merges conflicting Tailwind utilities cleanly including custom theme tokens', () => {
    expect(cn('px-2 py-1 text-sm text-fg', 'px-4 text-muted')).toBe(
      'py-1 text-sm px-4 text-muted',
    );
  });
});

describe('Button', () => {
  it('renders variants, supports keyboard activation, and includes focus-visible ring', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <Button variant="primary" size="md" onClick={onClick}>
        تأیید
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'تأیید' });
    expect(button.className).toContain('focus-visible:ring-2');
    expect(button.className).toContain('bg-brand');

    button.focus();
    await user.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);

    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('disables interaction and shows loading indicator when isLoading is true', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <Button variant="danger" isLoading onClick={onClick}>
        حذف
      </Button>,
    );

    const button = screen.getByRole('button', { name: /حذف/ });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText(fa.common.loading)).toBeInTheDocument();

    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Dialog', () => {
  it('opens with dir="rtl", traps focus, closes on Escape, and restores focus to trigger', async () => {
    const user = userEvent.setup();

    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>باز کردن</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>عنوان گفتگو</DialogTitle>
            <DialogDescription>توضیحات نمونه برای پنجره.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary">اقدام داخلی</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );

    const trigger = screen.getByRole('button', { name: 'باز کردن' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'عنوان گفتگو' });
    expect(dialog).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('توضیحات نمونه برای پنجره.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: fa.common.close })).toBeInTheDocument();

    // Tab cycles inside the modal instead of escaping to background content
    await user.tab();
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });
});

describe('Drawer', () => {
  it('renders RTL logical positioning and closes on Escape', async () => {
    const user = userEvent.setup();

    render(
      <Drawer>
        <DrawerTrigger asChild>
          <Button variant="secondary">نمایش کشو</Button>
        </DrawerTrigger>
        <DrawerContent side="start" size="lg">
          <DrawerHeader>
            <DrawerTitle>پیش‌نمایش سند</DrawerTitle>
            <DrawerDescription>جزئیات کشوی کناری</DrawerDescription>
          </DrawerHeader>
          <DrawerBody>محتوای کشو</DrawerBody>
          <DrawerFooter>
            <Button size="sm">بستن</Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>,
    );

    await user.click(screen.getByRole('button', { name: 'نمایش کشو' }));

    const drawer = screen.getByRole('dialog', { name: 'پیش‌نمایش سند' });
    expect(drawer).toHaveAttribute('dir', 'rtl');
    expect(drawer.className).toContain('start-0');
    expect(drawer.className).toContain('border-e');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});

describe('Select', () => {
  it('supports RTL display and keyboard selection', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    function SelectHarness() {
      const [value, setValue] = useState('viewer');
      return (
        <Select
          value={value}
          onValueChange={(next) => {
            setValue(next);
            onValueChange(next);
          }}
        >
          <SelectTrigger aria-label="انتخاب نقش">
            <SelectValue placeholder="انتخاب کنید" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="viewer">بیننده</SelectItem>
            <SelectItem value="editor">ویرایشگر</SelectItem>
            <SelectItem value="owner">مالک</SelectItem>
          </SelectContent>
        </Select>
      );
    }

    render(<SelectHarness />);

    const trigger = screen.getByRole('combobox', { name: 'انتخاب نقش' });
    expect(trigger).toHaveAttribute('dir', 'rtl');
    expect(trigger).toHaveTextContent('بیننده');

    trigger.focus();
    await user.keyboard('{ArrowDown}');

    const listbox = await screen.findByRole('listbox');
    expect(listbox).toBeInTheDocument();

    await user.keyboard('{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('editor');
    expect(trigger).toHaveTextContent('ویرایشگر');
  });
});

describe('Card, Badge, Tooltip, Skeleton, and EmptyState', () => {
  it('renders structural primitives with expected semantics', async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider delayDuration={0}>
        <Card>
          <CardHeader>
            <CardTitle>عنوان کارت</CardTitle>
            <CardDescription>توضیح کوتاه کارت</CardDescription>
          </CardHeader>
          <CardContent>
            <Badge variant="success" dot pulse>
              آماده
            </Badge>
            <Skeleton data-testid="skeleton" className="h-4 w-24" />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="sm">
                  راهنما
                </Button>
              </TooltipTrigger>
              <TooltipContent>متن راهنما</TooltipContent>
            </Tooltip>
          </CardContent>
          <CardFooter>پاورقی</CardFooter>
        </Card>
        <EmptyState
          icon={<FolderOpen className="h-5 w-5" />}
          title="مجموعه‌ای نیست"
          description="اولین مجموعه را بسازید."
          action={<Button size="sm">ایجاد</Button>}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText('عنوان کارت')).toBeInTheDocument();
    expect(screen.getByText('توضیح کوتاه کارت')).toBeInTheDocument();
    expect(screen.getByText('آماده')).toBeInTheDocument();
    expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('مجموعه‌ای نیست')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ایجاد' })).toBeInTheDocument();

    await user.hover(screen.getByRole('button', { name: 'راهنما' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('متن راهنما');
  });
});
