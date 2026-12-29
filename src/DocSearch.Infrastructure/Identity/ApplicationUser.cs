using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Identity;

namespace DocSearch.Infrastructure.Identity;

public sealed class ApplicationUser : IdentityUser
{
    [MaxLength(120)]
    public string? DisplayName { get; set; }
}
