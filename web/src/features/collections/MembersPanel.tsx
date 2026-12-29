import { Shield, Trash2, UserPlus, Users } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { collectionsApi } from '../../api/endpoints';
import type { CollectionMemberDto, CollectionRole } from '../../api/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useToast } from '../../components/Toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/Select';
import { fa } from '../../i18n/fa';
import { cn } from '../../lib/cn';
import { ROLE_BADGE_VARIANT, ROLE_ORDER } from './collectionMeta';

const ROLE_OPTIONS: ReadonlyArray<CollectionRole> = ['Viewer', 'Editor', 'Owner'];

export interface MembersPanelProps {
  collectionId: string;
  members: CollectionMemberDto[];
  currentUserId?: string;
  externalError: unknown;
  removingMemberId: string | null;
  onDismissExternalError: () => void;
  onMembersChange: (updater: (prev: CollectionMemberDto[]) => CollectionMemberDto[]) => void;
  onRequestRemoveMember: (member: CollectionMemberDto) => void;
}

export function MembersPanel({
  collectionId,
  members,
  currentUserId,
  externalError,
  removingMemberId,
  onDismissExternalError,
  onMembersChange,
  onRequestRemoveMember,
}: MembersPanelProps) {
  const { showToast } = useToast();

  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<CollectionRole>('Viewer');
  const [memberEmailError, setMemberEmailError] = useState<string | null>(null);
  const [membersError, setMembersError] = useState<unknown>(null);
  const [isSavingMember, setIsSavingMember] = useState(false);
  const [updatingMemberId, setUpdatingMemberId] = useState<string | null>(null);

  const memberEmailId = useId();
  const memberEmailErrorId = useId();
  const memberRoleId = useId();
  const memberRoleLabelId = useId();

  const ownerCount = useMemo(
    () => members.filter((member) => member.role === 'Owner').length,
    [members],
  );

  const sortedMembers = useMemo(
    () =>
      [...members].sort((a, b) => {
        const roleDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
        if (roleDiff !== 0) return roleDiff;
        if (currentUserId) {
          if (a.userId === currentUserId && b.userId !== currentUserId) return -1;
          if (b.userId === currentUserId && a.userId !== currentUserId) return 1;
        }
        return a.email.localeCompare(b.email);
      }),
    [members, currentUserId],
  );

  const activeError = membersError ?? externalError;

  const dismissActiveError = () => {
    setMembersError(null);
    onDismissExternalError();
  };

  const handleUpsertMember = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedEmail = memberEmail.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setMemberEmailError(fa.collectionDetail.members.emailRequired);
      return;
    }

    setMemberEmailError(null);
    setMembersError(null);
    onDismissExternalError();
    setIsSavingMember(true);
    try {
      const saved = await collectionsApi.upsertMember(collectionId, {
        email: trimmedEmail,
        role: memberRole,
      });
      onMembersChange((prev) => {
        const exists = prev.some((member) => member.userId === saved.userId);
        return exists
          ? prev.map((member) => (member.userId === saved.userId ? saved : member))
          : [...prev, saved];
      });
      setMemberEmail('');
      showToast(fa.collectionDetail.members.updatedSuccess, 'success');
    } catch (err) {
      setMembersError(err);
    } finally {
      setIsSavingMember(false);
    }
  };

  const handleInlineRoleChange = async (member: CollectionMemberDto, nextRole: CollectionRole) => {
    if (nextRole === member.role) return;
    setMembersError(null);
    onDismissExternalError();
    setUpdatingMemberId(member.userId);
    try {
      const saved = await collectionsApi.upsertMember(collectionId, {
        email: member.email,
        role: nextRole,
      });
      onMembersChange((prev) =>
        prev.map((item) => (item.userId === saved.userId ? saved : item)),
      );
      showToast(
        fa.collectionDetail.members.roleUpdatedSuccess(member.email, fa.roles[saved.role]),
        'success',
      );
    } catch (err) {
      // Do not mutate members state on failure so the Radix Select stays rolled back to member.role.
      setMembersError(err);
    } finally {
      setUpdatingMemberId(null);
    }
  };

  return (
    <Card
      aria-label={fa.collectionDetail.membersSectionTitle}
      role="region"
      className="space-y-5 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="m-0 text-base font-semibold text-fg">
            {fa.collectionDetail.membersSectionTitle}
          </h2>
          <Badge variant="neutral">{fa.common.totalItems(members.length)}</Badge>
        </div>
      </div>

      {activeError !== null && (
        <ErrorAlert error={activeError} context="member" onDismiss={dismissActiveError} />
      )}

      <form
        className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-subtle/40 p-4 md:grid-cols-[minmax(0,1fr)_12rem_auto] md:items-end"
        onSubmit={handleUpsertMember}
        noValidate
      >
        <div className="space-y-1.5">
          <label htmlFor={memberEmailId} className="block text-sm font-medium text-fg">
            {fa.collectionDetail.members.emailLabel}
          </label>
          <input
            id={memberEmailId}
            type="email"
            dir="ltr"
            placeholder={fa.collectionDetail.members.emailPlaceholder}
            value={memberEmail}
            disabled={isSavingMember}
            onChange={(event) => {
              setMemberEmail(event.target.value);
              if (memberEmailError) setMemberEmailError(null);
              if (activeError !== null) dismissActiveError();
            }}
            aria-invalid={Boolean(memberEmailError)}
            aria-describedby={memberEmailError ? memberEmailErrorId : undefined}
            className={cn(
              'min-h-10 w-full rounded-lg border bg-surface px-3.5 py-2 text-start text-sm text-fg transition-colors',
              'placeholder:text-muted/75',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand',
              memberEmailError
                ? 'border-danger focus-visible:ring-danger focus-visible:border-danger'
                : 'border-border hover:border-slate-300 dark:hover:border-slate-700',
            )}
          />
          {memberEmailError && (
            <p
              id={memberEmailErrorId}
              role="alert"
              className="m-0 text-xs font-medium text-danger"
            >
              {memberEmailError}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            id={memberRoleLabelId}
            htmlFor={memberRoleId}
            className="block text-sm font-medium text-fg"
          >
            {fa.collectionDetail.members.roleLabel}
          </label>
          <Select
            value={memberRole}
            disabled={isSavingMember}
            onValueChange={(nextValue) => {
              if (nextValue === 'Viewer' || nextValue === 'Editor' || nextValue === 'Owner') {
                setMemberRole(nextValue);
                if (activeError !== null) dismissActiveError();
              }
            }}
          >
            <SelectTrigger id={memberRoleId} aria-labelledby={memberRoleLabelId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROLE_OPTIONS.map((role) => (
                <SelectItem key={role} value={role}>
                  {fa.roles[role]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Button type="submit" isLoading={isSavingMember} className="self-start md:self-auto">
          {!isSavingMember && <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />}
          <span>
            {isSavingMember
              ? fa.collectionDetail.members.adding
              : fa.collectionDetail.members.addButton}
          </span>
        </Button>
      </form>

      {sortedMembers.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={fa.collectionDetail.members.empty}
        />
      ) : (
        <ul className="m-0 list-none divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface p-0">
          {sortedMembers.map((member) => {
            const isSoleOwner = ownerCount === 1 && member.role === 'Owner';
            const isSelf = Boolean(currentUserId && member.userId === currentUserId);
            const isLockedRow = isSoleOwner || (ownerCount > 1 && isSelf);
            const isRowBusy =
              updatingMemberId === member.userId || removingMemberId === member.userId;

            return (
              <li
                key={member.userId}
                className="flex flex-col gap-3 p-4 transition-colors hover:bg-subtle/40 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 truncate text-sm font-medium text-fg">
                    <bdi dir="ltr">{member.email}</bdi>
                  </span>
                  {isSoleOwner ? (
                    <Badge variant="primary">
                      <Shield className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{fa.collectionDetail.members.primaryOwnerBadge}</span>
                    </Badge>
                  ) : (
                    <Badge variant={ROLE_BADGE_VARIANT[member.role]}>
                      {fa.roles[member.role]}
                    </Badge>
                  )}
                  {isSelf && (
                    <Badge variant="accent">{fa.collectionDetail.members.youBadge}</Badge>
                  )}
                </div>

                {isLockedRow ? (
                  <div
                    className="inline-flex items-center gap-1.5 text-xs text-muted"
                    title={
                      isSoleOwner
                        ? fa.collectionDetail.members.protectedOwnerHint
                        : fa.collectionDetail.members.selfRowProtectedHint
                    }
                  >
                    <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {isSoleOwner
                        ? fa.collectionDetail.members.protectedOwnerHint
                        : fa.collectionDetail.members.selfRowProtectedHint}
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {updatingMemberId === member.userId && (
                      <span className="text-xs text-muted">
                        {fa.collectionDetail.members.savingRole}
                      </span>
                    )}
                    <Select
                      value={member.role}
                      disabled={isRowBusy}
                      onValueChange={(nextValue) => {
                        if (
                          nextValue === 'Viewer' ||
                          nextValue === 'Editor' ||
                          nextValue === 'Owner'
                        ) {
                          void handleInlineRoleChange(member, nextValue);
                        }
                      }}
                    >
                      <SelectTrigger
                        aria-label={fa.collectionDetail.members.rowRoleAriaLabel(member.email)}
                        className="min-h-9 w-36 text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_OPTIONS.map((role) => (
                          <SelectItem key={role} value={role}>
                            {fa.roles[role]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      disabled={isRowBusy}
                      onClick={() => onRequestRemoveMember(member)}
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {removingMemberId === member.userId
                          ? fa.common.deleting
                          : fa.collectionDetail.members.removeButton}
                      </span>
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
