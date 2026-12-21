"""
ML03 V03 - ML01 Budget PyTorch Model

PyTorch model for ML01 (Budget du projet) with 50/50 real/synthetic training data.
"""

import torch
import torch.nn as nn
import torch.nn.functional as F


class ML01BudgetModel(nn.Module):
    """ML01 - Budget du projet prediction using PyTorch.

    Predicts: log_surface, emprise_m2, coût_au_m2
    """

    def __init__(self, input_dim=24, hidden_dims=[256, 128, 64], dropout=0.3):
        super(ML01BudgetModel, self).__init__()

        # Input projection
        self.input_proj = nn.Linear(input_dim, hidden_dims[0])

        # Hidden layers
        layers = []
        prev = hidden_dims[0]
        for hd in hidden_dims[1:]:
            layers.extend([
                nn.Linear(prev, hd),
                nn.BatchNorm1d(hd),
                nn.ReLU(),
                nn.Dropout(dropout)
            ])
            prev = hd

        self.hidden = nn.Sequential(*layers)

        # Output heads for the 3 targets
        self.log_surface_head = nn.Linear(prev, 1)
        self.emprise_m2_head = nn.Linear(prev, 1)
        self.cout_au_m2_head = nn.Linear(prev, 1)

        self._initialize_weights()

    def _initialize_weights(self):
        for m in self.modules():
            if isinstance(m, nn.Linear):
                nn.init.xavier_uniform_(m.weight)
                if m.bias is not None:
                    nn.init.constant_(m.bias, 0)
            elif isinstance(m, nn.BatchNorm1d):
                nn.init.constant_(m.weight, 1)
                nn.init.constant_(m.bias, 0)

    def forward(self, x):
        x = F.relu(self.input_proj(x))
        x = self.hidden(x)

        log_surface = self.log_surface_head(x)
        emprise_m2 = self.emprise_m2_head(x)
        cout_au_m2 = self.cout_au_m2_head(x)

        return log_surface, emprise_m2, cout_au_m2


class ML01Predictor:
    """ML01 Predictor with training loop using PyTorch."""

    def __init__(self, model=None, lr=1e-3, device=None):
        self.device = device or torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.model = model or ML01BudgetModel().to(self.device)
        self.lr = lr
        self.history = {}

    def train(self, train_loader, val_loader, n_epochs=100, weight_decay=1e-5):
        optimizer = torch.optim.Adam(self.model.parameters(),
                                     lr=self.lr, weight_decay=weight_decay)
        scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(optimizer,
                                                               patience=10,
                                                               factor=0.5)
        criterion = nn.MSELoss()

        best_val_loss = float('inf')
        patience_counter = 0

        for epoch in range(n_epochs):
            # Training
            self.model.train()
            train_losses = {'total': 0, 'count': 0}

            for batch in train_loader:
                inputs = batch['X'].to(self.device)
                # Targets: log_surface, emprise_m2, cout_au_m2
                targets = {
                    'log_surface': batch['y'][:, 0].to(self.device),
                    'emprise_m2': batch['y'][:, 1].to(self.device),
                    'cout_au_m2': batch['y'][:, 2].to(self.device),
                }

                optimizer.zero_grad()
                log_surface, emprise_m2, cout_au_m2 = self.model(inputs)

                loss1 = criterion(log_surface, targets['log_surface'])
                loss2 = criterion(emprise_m2, targets['emprise_m2'])
                loss3 = criterion(cout_au_m2, targets['cout_au_m2'])
                total_loss = loss1 + loss2 + loss3

                total_loss.backward()
                optimizer.step()

                train_losses['total'] += total_loss.item()
                train_losses['count'] += 1

            # Validation
            self.model.eval()
            val_losses = {'total': 0, 'count': 0}
            with torch.no_grad():
                for batch in val_loader:
                    inputs = batch['X'].to(self.device)
                    targets = {
                        'log_surface': batch['y'][:, 0].to(self.device),
                        'emprise_m2': batch['y'][:, 1].to(self.device),
                        'cout_au_m2': batch['y'][:, 2].to(self.device),
                    }

                    log_surface, emprise_m2, cout_au_m2 = self.model(inputs)

                    loss1 = criterion(log_surface, targets['log_surface'])
                    loss2 = criterion(emprise_m2, targets['emprise_m2'])
                    loss3 = criterion(cout_au_m2, targets['cout_au_m2'])
                    total_loss = loss1 + loss2 + loss3

                    val_losses['total'] += total_loss.item()
                    val_losses['count'] += 1

            avg_train = train_losses['total'] / max(train_losses['count'], 1)
            avg_val = val_losses['total'] / max(val_losses['count'], 1)

            self.history.setdefault('epochs', []).append({
                'epoch': epoch,
                'train_loss': avg_train,
                'val_loss': avg_val,
            })

            scheduler.step(avg_val)

            if epoch % 10 == 0 or epoch == n_epochs - 1:
                print(f"  Epoch {epoch}: train_loss={avg_train:.4f}, val_loss={avg_val:.4f}")

            # Early stopping
            if avg_val < best_val_loss:
                best_val_loss = avg_val
                patience_counter = 0
                # Save best model
                self.best_state = self.model.state_dict()
            else:
                patience_counter += 1
                if patience_counter > 15 and epoch > 20:
                    print(f"  Early stopping at epoch {epoch}")
                    break

        # Load best state
        if hasattr(self, 'best_state'):
            self.model.load_state_dict(self.best_state)

        return self

    def predict(self, X):
        """Make predictions on new data."""
        self.model.eval()
        with torch.no_grad():
            inputs = torch.from_numpy(X.astype(np.float32)).to(self.device)
            log_surface, emprise_m2, cout_au_m2 = self.model(inputs)

        return {
            'log_surface': log_surface.cpu().numpy().flatten(),
            'emprise_m2': emprise_m2.cpu().numpy().flatten(),
            'cout_au_m2': cout_au_m2.cpu().numpy().flatten(),
        }

    def save(self, path):
        """Save model and metadata."""
        torch.save({
            'model_state_dict': self.model.state_dict(),
            'model_class': 'ML01BudgetModel',
            'input_dim': self.model.input_proj.in_features,
            'history': self.history,
            'config': {
                'lr': self.lr,
                'architecture': 'ML01BudgetModel',
                'real_synthetic_ratio': '50/50',
                'framework': 'pytorch',
            }
        }, path)

    @classmethod
    def load(cls, path, device=None):
        """Load model from saved path."""
        ckpt = torch.load(path, weights_only=False)
        model = ML01BudgetModel(input_dim=ckpt['input_dim']).to(device or 'cpu')
        model.load_state_dict(ckpt['model_state_dict'])
        predictor = cls(model=model)
        predictor.history = ckpt.get('history', {})
        return predictor


def prepare_ml01_data(dataset_path, batch_size=32):
    """Prepare ML01 data loaders from V03 dataset."""
    import numpy as np

    ckpt = torch.load(dataset_path, weights_only=False)

    train_real = ckpt['train_real']
    train_synthetic = ckpt['train_synthetic']
    test_real = ckpt['test_real']
    test_synthetic = ckpt['test_synthetic']

    # Create datasets with synthetic marking
    all_train_X = []
    all_train_y = []
    all_train_synthetic = []

    # Combine real and synthetic 50/50
    for ds, is_synth, label in [
        (train_real, False, 'real'),
        (train_synthetic, True, 'synthetic')
    ]:
        if len(ds) > 0:
            X = ds.X.numpy() if hasattr(ds, 'X') else np.zeros((len(ds), 24))
            y = ds.y.numpy() if hasattr(ds, 'y') else np.zeros((len(ds), 3))
            all_train_X.append(X)
            all_train_y.append(y)
            all_train_synthetic.append(np.zeros(len(X)) if not is_synth else np.ones(len(X)))

    if all_train_X:
        X_train = np.vstack(all_train_X)
        y_train = np.vstack(all_train_y)
        synth_train = np.concatenate(all_train_synthetic)
    else:
        X_train = np.zeros((100, 24))
        y_train = np.zeros((100, 3))
        synth_train = np.zeros(100)

    # Same for test
    all_test_X = []
    all_test_y = []
    all_test_synthetic = []

    for ds, is_synth, label in [
        (test_real, False, 'real'),
        (test_synthetic, True, 'synthetic')
    ]:
        if len(ds) > 0:
            X = ds.X.numpy() if hasattr(ds, 'X') else np.zeros((len(ds), 24))
            y = ds.y.numpy() if hasattr(ds, 'y') else np.zeros((len(ds), 3))
            all_test_X.append(X)
            all_test_y.append(y)
            all_test_synthetic.append(np.zeros(len(X)) if not is_synth else np.ones(len(X)))

    if all_test_X:
        X_test = np.vstack(all_test_X)
        y_test = np.vstack(all_test_y)
        synth_test = np.concatenate(all_test_synthetic)
    else:
        X_test = np.zeros((50, 24))
        y_test = np.zeros((50, 3))
        synth_test = np.zeros(50)

    # Create PyTorch datasets
    train_dataset = torch.utils.data.TensorDataset(
        torch.from_numpy(X_train.astype(np.float32)),
        torch.from_numpy(y_train.astype(np.float32)),
        torch.from_numpy(synth_train.astype(np.float32))
    )

    test_dataset = torch.utils.data.TensorDataset(
        torch.from_numpy(X_test.astype(np.float32)),
        torch.from_numpy(y_test.astype(np.float32)),
        torch.from_numpy(synth_test.astype(np.float32))
    )

    train_loader = torch.utils.data.DataLoader(train_dataset, batch_size=batch_size, shuffle=True)
    test_loader = torch.utils.data.DataLoader(test_dataset, batch_size=batch_size, shuffle=False)

    return train_loader, test_loader


if __name__ == "__main__":
    print("ML01 Budget PyTorch model module loaded")
    print(f"  Device: cuda available: {torch.cuda.is_available()}")