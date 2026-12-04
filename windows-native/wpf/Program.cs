using System.IO;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

internal static class Program
{
    private const string Host = "exam.jamals.local";

    [STAThread]
    private static void Main()
    {
        var app = new Application();
        var view = new WebView2();
        var window = new Window
        {
            Title = "JAMALS EXAM PORTAL",
            Width = 1100,
            Height = 800,
            Content = view,
        };

        window.Loaded += async (_, _) =>
        {
            try
            {
                var cache = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "JamalsExam", "WebView2");
                var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: cache);
                await view.EnsureCoreWebView2Async(environment);
                var core = view.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping(
                    Host, Path.Combine(AppContext.BaseDirectory, "student"),
                    CoreWebView2HostResourceAccessKind.DenyCors);
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.AreHostObjectsAllowed = false;
                core.NavigationStarting += (_, eventArgs) =>
                {
                    eventArgs.Cancel = !Uri.TryCreate(eventArgs.Uri, UriKind.Absolute, out var destination)
                        || destination.Scheme != "https" || destination.Host != Host;
                };
                core.NewWindowRequested += (_, eventArgs) => eventArgs.Handled = true;
                view.Source = new Uri($"https://{Host}/index.html");
            }
            catch
            {
                MessageBox.Show(window, "Xatolik yuz berdi, proktorga murojaat qiling", window.Title);
                window.Close();
            }
        };

        window.Closed += (_, _) => view.Dispose();
        app.Run(window);
    }
}
